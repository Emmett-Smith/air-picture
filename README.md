# Air Picture: tracking real aircraft with simulated radars

Real aircraft over San Francisco Bay, watched by three made-up radars that are noisy, miss things and report things that are not there. A tracker sees only the radar readings and has to work out how many aircraft there are, where they are and where they are going. The page scores it against the real positions as it runs.

**[Open it in your browser](https://emmett-smith.github.io/air-picture/)**. Nothing to install.

![Tracks forming over the Bay Area](screenshots/main.png)

Try **False alarm storm**, **Radars half blind** or **Lose two radars**, and click a green marker to compare what the tracker believes with the truth.

## What is real, what is simulated, what is computed

| | |
| --- | --- |
| **Real, from a public feed** | Aircraft positions, heights and speeds: about five minutes recorded from [adsb.lol](https://adsb.lol) on Dec 25, 2026 |
| **Simulated** | The three radars: where they are, how fast they turn, their errors, misses and false alarms |
| **Computed here** | Every track, its speed and uncertainty, whether it is turning, and all the scores |

The website plays the recording. The feed does not let web pages read it directly, so live aircraft need the local version below.

## Result

Average 3D position error over 10 runs of the recording for each row, with random numbers not used for tuning:

| Conditions | One radar reading | One filter | Two filters | Aircraft being tracked |
| --- | ---: | ---: | ---: | ---: |
| Normal | 468 m | 329 m | **319 m** | 98% |
| 10 times the false alarms | 468 m | 335 m | **316 m** | 98% |
| Half the detections | 469 m | 379 m | **366 m** | 80% |

- About one extra track is on screen at any moment that matches no aircraft in range.
- The tracker's stated uncertainty is close to its real error: 2.8 on a scale where 3 is ideal, and higher would mean overconfident.
- Two filters beat one by only 3 to 6%, once the single filter was tuned just as carefully. Speed estimates improve by 6 to 10%.
- Choosing the best overall match between readings and tracks gave 1.0 extra tracks. Taking the nearest reading first gave 2.7.
- Losing half the detections hurts far more than ten times the false alarms.

Errors are hundreds of meters mostly because a small angle error is a long way at 150 km.

![Twenty times the usual false alarms](screenshots/storm.png)

## How it works

1. **Radars** ([sim.js](sim.js)) sweep around and measure range, bearing and height angle, each with its own error.
2. **Matching** ([tracker.js](tracker.js)): readings too far from a track to be plausible are ruled out, then the Hungarian algorithm picks the best overall pairing.
3. **Filtering:** each track runs two Kalman filters, one expecting steady flight and one expecting turns, blended by which explains the readings better (an interacting multiple model filter).
4. **Starting and stopping:** four matched readings make a track. Nine misses in a row, or 35 seconds of silence, end it.

All of it is written from scratch. Only the 3D drawing uses a library.

## Limits

- The radars are invented and simple: no terrain, weather, or two aircraft blurring into one.
- "Truth" is what the aircraft reported, with smooth curves between reports a few seconds apart.
- One recording of 40 aircraft on a quiet evening. Busy airspace would be harder.

## Run it yourself

```bash
node serve.mjs                  # http://localhost:8000, with a button for live aircraft
node --test tests/test.js
node bench.mjs 10 1001          # the table above, about 2 minutes
```

Needs Node 18 or later and nothing else.

Aircraft data: adsb.lol contributors, under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). `recorded.json` is a trimmed copy under the same license, with aircraft IDs replaced and private callsigns removed. Coastline: Natural Earth. Drawing: [three.js](https://threejs.org) (MIT). Built with AI assistance.
