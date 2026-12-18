"""Download airport history, back-test the fog model honestly, then train the final model.

Back-test design (no peeking):
  * Each of the last 5 winters is predicted by a model trained only on earlier winters.
  * The alert threshold (0.30) is fixed in advance, not tuned on the test winters.
  * We report the same numbers for a simpler baseline so improvements are visible.

Data: Iowa Environmental Mesonet ASOS/METAR archive (mesonet.agron.iastate.edu), free.

Usage: python scripts/train_fog.py VIDP VILK --data .cache/metar --out models
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import sys
import urllib.request

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics import brier_score_loss, roc_auc_score

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from winter_safe.fog import FEATURES, FOG_MONTHS, FogModel, clearing_table, features, normalise_iem, targets  # noqa: E402

ALERT_AT = 0.30
LIMITS = (100, 200, 400, 600)
BASELINE = ["e_temp", "e_dewp", "e_rh", "e_wspd", "e_pres", "e_vis", "a_temp", "a_dewp", "a_wspd",
            "a_pres", "dep_evening", "pm", "doy"]


def download(station: str, folder: str, first: int = 2012, last: int = 2026):
    os.makedirs(folder, exist_ok=True)
    for y in range(first, last):
        path = os.path.join(folder, f"m_{station}_{y}.csv")
        if os.path.exists(path):
            continue
        url = ("https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?"
               f"station={station}&data=tmpc&data=dwpc&data=relh&data=drct&data=sknt&data=alti&data=vsby&data=wxcodes"
               f"&year1={y}&month1=11&day1=1&year2={y + 1}&month2=3&day2=1&tz=Etc/UTC&format=onlycomma"
               "&latlon=no&missing=M&trace=T&direct=no&report_type=3&report_type=4")
        try:
            urllib.request.urlretrieve(url, path)
        except Exception as e:  # keep going: some winters are missing in the archive
            print(f"  {station} {y}: {e}")


def load(station: str, folder: str) -> pd.DataFrame:
    parts = []
    for f in sorted(glob.glob(os.path.join(folder, f"m_{station}_*.csv"))):
        try:
            d = pd.read_csv(f, na_values=["M", "T"], low_memory=False)
        except Exception:
            continue
        if "vsby" in d and len(d) > 500:
            parts.append(d)
    return normalise_iem(pd.concat(parts, ignore_index=True))


def dataset(obs):
    X = features(obs)
    X = X.join(targets(obs).rename("y")).dropna(subset=["y"])
    X = X[X.index.month.isin(FOG_MONTHS)]
    X["season"] = np.where(X.index.month >= 7, X.index.year, X.index.year - 1)
    return X


def backtest(X, limit, cols, blend=True):
    y = (X.y < limit).astype(int)
    seasons = sorted(X.season.unique())[-5:]
    p = pd.Series(index=X.index, dtype=float)
    for s in seasons:
        tr, te = X.season < s, X.season == s
        if blend:
            p[te] = FogModel.predict_one(FogModel.fit_one(X[tr][cols], y[tr]), X[te][cols])
        else:
            lr, _ = FogModel.fit_one(X[tr][cols], y[tr])
            p[te] = lr.predict_proba(X[te][cols])[:, 1]
    k = p.notna()
    yy, pp = y[k], p[k]
    alert = pp >= ALERT_AT
    return {
        "test_winters": f"{seasons[0]}-{seasons[-1] + 1}", "mornings": int(k.sum()), "fog_mornings": int(yy.sum()),
        "auc": round(float(roc_auc_score(yy, pp)), 3), "brier": round(float(brier_score_loss(yy, pp)), 3),
        "caught": int((alert & (yy == 1)).sum()), "false_alarms": int((alert & (yy == 0)).sum()),
        "alert_at": ALERT_AT,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("stations", nargs="+")
    ap.add_argument("--data", default=".cache/metar")
    ap.add_argument("--out", default="models")
    ap.add_argument("--no-download", action="store_true")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    report = {}
    for st in a.stations:
        if not a.no_download:
            download(st, a.data)
        obs = load(st, a.data)
        X = dataset(obs)
        report[st] = {}
        models, metrics = {}, {}
        for lim in LIMITS:
            base = backtest(X, lim, BASELINE, blend=False)
            new = backtest(X, lim, FEATURES, blend=True)
            report[st][str(lim)] = {"baseline": base, "winter_safe": new}
            metrics[str(lim)] = new
            print(f"{st} <{lim} m  baseline: caught {base['caught']}/{base['fog_mornings']}, false {base['false_alarms']}, "
                  f"AUC {base['auc']}  |  winter-safe: caught {new['caught']}/{new['fog_mornings']}, "
                  f"false {new['false_alarms']}, AUC {new['auc']}")
            y = (X.y < lim).astype(int)
            models[str(lim)] = FogModel.fit_one(X[FEATURES], y)
        clearing = clearing_table(obs)
        joblib.dump(FogModel(st, models, clearing, metrics), os.path.join(a.out, f"fog_{st}.joblib"), compress=3)
        report[st]["clearing_7am"] = clearing
    with open(os.path.join(a.out, "fog_backtest.json"), "w") as f:
        json.dump(report, f, indent=2)


if __name__ == "__main__":
    main()
