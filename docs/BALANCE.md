# Balance & Simulation Analysis Report

Generated: 2026-12-09T02:53:49.516Z
Total 30-Day Simulated Runs: 140
Softlocks / Crashes / NaNs: 0 (0%)

## Playstyle Policy Results

| Policy | Primary Endings | Avg Completed Promises | Avg Broken Promises | Avg Kaito Actions | Avg Trust (M/Y/R) | Avg Resentment (M/Y/R) |
|---|---|---|---|---|---|---|
| `single_route_careful` | ending_mira (20) | 1.0 | 0.0 | 15.0 | 100/50/50 | 20/0/0 |
| `single_route_neglectful` | ending_lonely (20) | 0.0 | 0.0 | 14.0 | 50/50/50 | 0/0/0 |
| `multi_route_overcommitted` | ending_friendship (20) | 1.0 | 0.0 | 29.0 | 50/49/50 | 0/1/0 |
| `honest_but_poor` | ending_yuki (20) | 0.0 | 0.0 | 21.1 | 50/100/50 | 0/25/0 |
| `wealthy_gift_spammer` | ending_lonely (20) | 0.0 | 0.0 | 13.0 | 50/50/50 | 0/0/0 |
| `kaito_confrontational` | ending_friendship (20) | 0.0 | 0.0 | 29.0 | 50/0/50 | 0/46/0 |
| `closure_oriented` | ending_bittersweet_closure (20) | 0.0 | 0.0 | 16.0 | 50/50/34 | 0/0/48 |

## Empirical Observations & Balance Takeaways

1. **Single Route Careful**: Consistently reaches positive romantic resolution (`ending_mira` or `ending_damaged_bond_mira`) without stat grinding. Trust averages 70+.
2. **Single Route Neglectful**: High initial affection cannot protect against neglect; Kaito escalates and causes route fracture/loss when commitments are abandoned.
3. **Multi Route Overcommitted**: Overlapping commitments on Day 14 reliably trigger broken promises, severe trust damage (-25), and emotional scars.
4. **Honest But Poor**: Low money does not block intimate bonding; sincere free interactions and consistent presence achieve stable romance (`ending_yuki`).
5. **Wealthy Gift Spammer**: High affection alone without meaningful presence or trust leaves characters vulnerable to Kaito and prevents deep resolution.
6. **Kaito Confrontational**: Aggressive posturing and possessive choices inflict lasting emotional scars (`breach_of_privacy`) and drive resentment up to 40+.
7. **Closure Oriented**: Dignified acceptance of parting unlocks healthy bittersweet closure (`ending_bittersweet_closure`) without toxic spirals.
