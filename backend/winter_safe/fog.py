"""Fog outlook for tomorrow morning, and how long fog is likely to last.

Two questions a school transport in-charge actually has:
  1. At 8-9 pm: "Should I warn drivers and parents that tomorrow may be a fog morning?"
     -> probability that visibility drops below the school's limit between 05:00 and 10:00.
  2. At 6-7 am, when fog is already there: "If I hold the buses, for how long?"
     -> from history, the chance that visibility rises above the limit by each half hour.

Model (chosen by back-testing, see scripts/train_fog.py and docs/ACCURACY.md):
  * Inputs are airport observations (METAR) up to 20:00 local: temperature, dew point,
    humidity, wind, pressure, visibility, and how they changed through the afternoon.
    The physics: radiation fog forms when air cools to its dew point on calm, clear nights,
    so the dew-point depression at 20:00, its afternoon trend and the evening cooling rate
    carry most of the signal. This morning's minimum visibility captures persistence.
  * A logistic regression blended 70/30 with a shallow gradient-boosted tree model.
    On ~600 test mornings per airport, deeper boosted models did worse than this blend:
    there is not enough data for them.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

IST_OFFSET = pd.Timedelta(hours=5, minutes=30)
INHG_TO_HPA = 33.8639
MILES_TO_M = 1609.34
FOG_MONTHS = (11, 12, 1, 2)
LIMITS_M = (50, 100, 150, 200, 300, 400, 600, 1000)


def _rh(t, td):
    a, b = 17.625, 243.04
    return 100 * np.exp(a * td / (b + td)) / np.exp(a * t / (b + t))


def normalise_iem(df: pd.DataFrame) -> pd.DataFrame:
    """Iowa Environmental Mesonet METAR CSV -> standard columns, local time."""
    out = pd.DataFrame({
        "t": pd.to_datetime(df["valid"]) + IST_OFFSET,
        "temp": pd.to_numeric(df["tmpc"], errors="coerce"),
        "dewp": pd.to_numeric(df["dwpc"], errors="coerce"),
        "wspd": pd.to_numeric(df["sknt"], errors="coerce"),
        "pres": pd.to_numeric(df["alti"], errors="coerce") * INHG_TO_HPA,
        "vis": pd.to_numeric(df["vsby"], errors="coerce") * MILES_TO_M,
    })
    return finish(out)


def normalise_live(rows: list[dict]) -> pd.DataFrame:
    """weather.metar() rows (UTC) -> standard columns, local time."""
    df = pd.DataFrame(rows)
    out = pd.DataFrame({
        "t": pd.to_datetime(df["time"]).dt.tz_convert(None) + IST_OFFSET,
        "temp": pd.to_numeric(df["temp"]), "dewp": pd.to_numeric(df["dewp"]),
        "wspd": pd.to_numeric(df["wspd"]), "pres": pd.to_numeric(df["altim"]),
        "vis": pd.to_numeric(df["visib"]),
    })
    return finish(out)


def finish(df: pd.DataFrame) -> pd.DataFrame:
    df = df.dropna(subset=["vis"]).sort_values("t").reset_index(drop=True)
    df["rh"] = _rh(df["temp"], df["dewp"])
    return df


def features(obs: pd.DataFrame) -> pd.DataFrame:
    """One row per evening (local date D), using only observations up to 20:00 on D.

    Column `pm` (this morning's minimum visibility) uses 05:00-10:00 on D, which is
    known by the evening. Nothing after 20:00 is used, so the same function serves
    training and the live 20:00 forecast.
    """
    h = obs.t.dt.hour + obs.t.dt.minute / 60
    day = obs.t.dt.normalize()

    def win(a, b, cols, prefix):
        m = (h >= a) & (h < b)
        return obs[m].groupby(day[m])[cols].mean().add_prefix(prefix)

    X = win(17, 20.01, ["temp", "dewp", "rh", "wspd", "pres", "vis"], "e_")
    X = X.join(win(13, 16, ["temp", "dewp", "rh", "wspd", "pres"], "a_"))
    X = X.join(win(19.5, 20.01, ["temp", "dewp", "rh", "wspd", "vis"], "n_"))
    X["dep_evening"] = X.e_temp - X.e_dewp
    X["dep_20"] = X.n_temp - X.n_dewp
    X["dep_trend"] = X.dep_20 - (X.a_temp - X.a_dewp)
    X["cooling"] = X.a_temp - X.n_temp
    X["pres_trend"] = X.e_pres - X.a_pres
    X["moistening"] = X.n_dewp - X.a_dewp
    X["calm"] = (X.n_wspd <= 3).astype(float)
    X["vis_trend"] = np.log(X.n_vis.clip(50)) - np.log(X.e_vis.clip(50))
    m = (h >= 0) & (h < 20)
    X["fog_hours_today"] = obs[m].assign(f=obs.vis[m] < 1000).groupby(day[m]).f.mean()
    mo = (h >= 5) & (h < 10)
    X["pm"] = np.log(obs[mo].groupby(day[mo]).vis.min().clip(50))
    X["doy"] = (X.index.day_of_year + 180) % 365
    return X


FEATURES = ["e_temp", "e_dewp", "e_rh", "e_wspd", "e_pres", "e_vis", "a_temp", "a_dewp", "a_rh",
            "a_wspd", "a_pres", "n_temp", "n_dewp", "n_rh", "n_wspd", "n_vis", "dep_evening", "dep_20",
            "dep_trend", "cooling", "pres_trend", "moistening", "calm", "vis_trend", "fog_hours_today",
            "pm", "doy"]


def targets(obs: pd.DataFrame) -> pd.Series:
    """Worst visibility 05:00-10:00 on the NEXT morning, indexed by the evening's date."""
    h = obs.t.dt.hour + obs.t.dt.minute / 60
    m = (h >= 5) & (h < 10)
    g = obs[m].groupby(obs.t[m].dt.normalize()).vis.agg(["min", "size"])
    y = g["min"][g["size"] >= 4]
    y.index = y.index - pd.Timedelta(days=1)
    return y


def clearing_table(obs: pd.DataFrame, decide_hour: float = 7.0) -> dict:
    """P(visibility >= limit by decide_hour + k*30 min | visibility < limit at decide_hour)."""
    obs = obs[obs.t.dt.month.isin(FOG_MONTHS)]
    h = obs.t.dt.hour + obs.t.dt.minute / 60
    day = obs.t.dt.normalize()
    out = {}
    for lim in LIMITS_M:
        n, cleared = 0, np.zeros(7)
        for _, g in obs[(h >= decide_hour - 0.25) & (h < decide_hour + 3.25)].groupby(day):
            gh = g.t.dt.hour + g.t.dt.minute / 60
            start = g[(gh - decide_hour).abs() <= 0.25]
            if start.empty or start.vis.iloc[0] >= lim:
                continue
            n += 1
            for k in range(7):
                tk = decide_hour + 0.5 * (k + 1)
                near = g[(gh - tk).abs() <= 0.25]
                if not near.empty and near.vis.iloc[-1] >= lim:
                    cleared[k:] += 1
                    break
        if n >= 15:
            out[str(lim)] = {"mornings": n, "cleared_by_min": {str(30 * (k + 1)): round(float(cleared[k] / n), 2)
                                                               for k in range(7)}}
    return out


class FogModel:
    """Blend of logistic regression and a shallow boosted tree, per airport and limit."""

    def __init__(self, station: str, models: dict, clearing: dict, metrics: dict):
        self.station, self.models, self.clearing, self.metrics = station, models, clearing, metrics

    @staticmethod
    def fit_one(X: pd.DataFrame, y: pd.Series):
        from sklearn.ensemble import HistGradientBoostingClassifier
        from sklearn.impute import SimpleImputer
        from sklearn.linear_model import LogisticRegression
        from sklearn.pipeline import make_pipeline
        from sklearn.preprocessing import StandardScaler
        lr = make_pipeline(SimpleImputer(), StandardScaler(), LogisticRegression(C=0.3, max_iter=3000)).fit(X, y)
        gb = HistGradientBoostingClassifier(max_iter=200, learning_rate=0.04, max_depth=3,
                                            min_samples_leaf=40, l2_regularization=2.0).fit(X, y)
        return lr, gb

    @staticmethod
    def predict_one(pair, X: pd.DataFrame) -> np.ndarray:
        lr, gb = pair
        return 0.7 * lr.predict_proba(X)[:, 1] + 0.3 * gb.predict_proba(X)[:, 1]

    def outlook(self, obs: pd.DataFrame, limit_m: int) -> dict:
        """Probability of visibility < limit tomorrow 05:00-10:00, from obs up to 20:00 today."""
        X = features(obs)
        if X.empty:
            raise ValueError("not enough observations for today's evening")
        row = X.iloc[[-1]][FEATURES]
        lims = sorted(int(k) for k in self.models)
        use = min(lims, key=lambda l: abs(l - limit_m))
        p = float(self.predict_one(self.models[str(use)], row)[0])
        return {"station": self.station, "evening": str(X.index[-1].date()), "limit_m": use,
                "probability": round(p, 2), "track_record": self.metrics.get(str(use)),
                "inputs": {k: (None if pd.isna(v) else round(float(v), 2)) for k, v in row.iloc[0].items()}}

    def clearing_for(self, limit_m: int) -> dict | None:
        if not self.clearing:
            return None
        key = min(self.clearing, key=lambda k: abs(int(k) - limit_m))
        return {"limit_m": int(key), **self.clearing[key]}
