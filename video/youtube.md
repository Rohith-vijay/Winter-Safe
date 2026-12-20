# YouTube upload

**File:** `video/winter-safe-final.mp4` (2:54, 1920×1080, 30 fps). **Subtitles:** upload `video/captions.srt` as English. **Thumbnail:** `video/thumbnail.png`.

## Title

Winter Safe: when to travel in fog, black ice and snow (Winter Hacks 2026, built on AWS)

## Description

In 2023, crashes in fog and mist killed 14,617 people on India's roads, about 40 a day. In the hills, black ice forms on shaded bends at dawn, and snow can shut a valley's only road for months.

Winter Safe tells the person who plans a trip for others which hour is lower-risk on their own road:
• It scores every departure hour of a real trip for fog, black ice and snow closures, and says why.
• At 5:30 am it re-checks against the latest airport observation, and a person approves every message before it is sent.
• It plays the drive at two hours side by side, compares car, bus and two-wheeler, and has an SOS that puts 112 and 108 first.

Live demo: https://main.d2dgfvrljuexjl.amplifyapp.com/?demo=1
Code: https://github.com/Rohith-vijay/Winter-Safe

Built on AWS: Lambda (Python), API Gateway, DynamoDB, EventBridge Scheduler, SNS, Amplify Hosting, Amazon Bedrock (wording messages, with a fixed template if it fails), Amazon Polly (this voiceover, generative voice Arjun). Map terrain: Terrain Tiles on AWS (Open Data).

AI tools used: Claude and Claude Code (research, code, tests and documentation, reviewed and committed by the team); Amazon Bedrock in the product; Amazon Polly for the voiceover.

Replays use real past days (Lucknow 16–17 Dec 2025, Shimla–Theog 24 Jan 2026). The Gurez case is synthetic. Risk numbers are model estimates, not measurements.

Sources:
• MoRTH, Road Accidents in India 2023, Table 3.8 (p. 48) and Annexure 25 (p. 163): https://morth.gov.in/backend/documents/uploaded/Road-Accident-in-India-2023-Publications.pdf
• Lucknow school timings moved after 9 am, Dec 2025 (India TV): https://www.indiatvnews.com/education/news/lucknow-school-timings-changed-amid-rising-cold-and-dense-fog-check-new-schedule-here-2025-12-17-1022176
• Lahaul-Spiti black-ice advisory (ThePrint): https://theprint.in/india/snow-forecast-lahaul-spiti-administration-issues-advisory-for-commuters/3122408/
• Gurez, October 2026 (Greater Kashmir; the family's account): https://www.greaterkashmir.com/kashmir/gurez-woman-dies-en-route-to-hospital-baby-stillborn-amid-referral-delay-12676914
• Fog back-test method and results: https://github.com/Rohith-vijay/Winter-Safe/blob/main/docs/ACCURACY.md

Chapters:
0:00 Same road, different hour
0:10 The problem
0:30 Three people, three deadlines
0:45 School bus in fog
1:25 Black ice
1:36 Ways to go
1:46 Ask Winter Safe
1:56 Snow and SOS
2:09 Accuracy
2:19 AWS
2:36 What comes next
