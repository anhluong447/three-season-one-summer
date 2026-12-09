# Compatibility shell browser verification

Generated: 2026-12-09T10:24:03.694Z

Status: **PASS**

| Check | Result | Detail |
| --- | --- | --- |
| artifact bytes match generated manifest | PASS | `{"sha256":"ad8f407189b0f10c40598b4fa57b2db85fef8f02dd7042064e4b6846c1fb5baa","expected":"ad8f407189b0f10c40598b4fa57b2db85fef8f02dd7042064e4b6846c1fb5baa","bytes":5409539}` |
| approved working data aggregate | PASS | `{"aggregate":"e8a413a6778ac1a656a771b5f70b6f9d0da1d82f8a3969473ac889564d506f9e"}` |
| legacy artifact boots inside the same-origin frame | PASS | `{}` |
| shell chrome renders and iframe is same-origin | PASS | `{"hasBar":true,"title":"Three Seasons: One Summer","overlayHidden":true,"frame":{"src":"http://127.0.0.1:58530/legacy/artifact.html","origin":"http://127.0.0.1:58530","topOrigin":"http://127.0.0.1:58530","focused":true}}` |
| shell focuses the game frame after ready | PASS | `{"src":"http://127.0.0.1:58530/legacy/artifact.html","origin":"http://127.0.0.1:58530","topOrigin":"http://127.0.0.1:58530","focused":true}` |
| embedded data is the approved working source | PASS | `{"tanaka":["green_tea","paperback"],"booth":["fruit_tart"],"endings":"[{\"id\":\"ending_damaged_bond_mira\",\"title\":\"The Uneven Pace\",\"cond\":{\"all\":[\"flag.romance_mira\",{\"any\":[\"rel.mira.has_scar.broken_promise\",\"rel.mira.resentment >= 25\",\"rel.mira.trust < 40\"]}]},\"priority\":105` |
| shell status mirrors title screen | PASS | `{"text":"Title screen · Day 1 · Buổi sáng · Phòng Của Bạn","phase":"ready","tone":"ready"}` |
| new game is playable through the embedded artifact | PASS | `{"playerName":"Alex","day":1,"slot":0,"place":"home","playSlots":0,"mode":"game","introPresses":8}` |
| shell status mirrors exploration state | PASS | `{"text":"Exploring · Day 1 · Buổi sáng · Phòng Của Bạn","phase":"ready","tone":"ready"}` |
| gameplay keys do not leak while shell chrome is focused | PASS | `{"focused":"shell-button","phoneOpened":false}` |
| gameplay keys reach the focused iframe | PASS | `{"iframeFocused":true}` |
| fullscreen does not change gameplay state | PASS | `{"beforeFullscreen":"{\"p\":\"Alex\",\"d\":1,\"l\":{\"map\":\"home\",\"x\":5,\"y\":6,\"dir\":\"up\",\"fpCamera\":{\"map\":\"home\",\"yaw\":0.24497866312686511,\"pitch\":0}},\"r\":1259742650}","afterFullscreen":"{\"p\":\"Alex\",\"d\":1,\"l\":{\"map\":\"home\",\"x\":5,\"y\":6,\"dir\":\"up\",\"fpCamera` |
| shell chrome actions write no storage | PASS | `{"writesBaseline":{"setItem":5,"keys":["__ts_probe","ts_first_person_2026_v1","threeSeasons.settings","ts_fp_repair_v2","threeSeasons.settings"]},"writesAfterShellActions":{"setItem":5,"keys":["__ts_probe","ts_first_person_2026_v1","threeSeasons.settings","ts_fp_repair_v2","threeSeasons.settings"]}}` |
| legacy Save API is the only gameplay storage writer | PASS | `{"writesBaseline":{"setItem":5,"keys":["__ts_probe","ts_first_person_2026_v1","threeSeasons.settings","ts_fp_repair_v2","threeSeasons.settings"]},"writesAfterSave":{"setItem":6,"keys":["__ts_probe","ts_first_person_2026_v1","threeSeasons.settings","ts_fp_repair_v2","threeSeasons.settings","threeSeas` |
| reload boots a fresh same-origin runtime and refocuses it | PASS | `{"focused":true,"origin":"http://127.0.0.1:58530","topOrigin":"http://127.0.0.1:58530","titleRows":["Trò chơi mới","Tiếp tục","Tải game","Cài đặt","Thoát"],"storage":{"setItem":1,"keys":["__ts_probe"]},"day":1,"mode":"title"}` |
| reload fetched the artifact again and did not duplicate saves | PASS | `{"artifactRequestsBefore":1,"artifactRequestsAfter":2,"storage":{"setItem":1,"keys":["__ts_probe"]}}` |
| shell status mirrors reloaded title | PASS | `{"text":"Title screen · Day 1 · Buổi sáng · Phòng Của Bạn","phase":"ready","tone":"ready"}` |
| continued playthrough survives the shell reload | PASS | `{"day":1,"place":"home","name":"Alex"}` |
| no external runtime requests | PASS | `{"externalRequests":[],"sameOriginRequests":10}` |
| no page errors or console errors | PASS | `{"pageErrors":[],"consoleErrors":[]}` |

Screenshot: `shell-exploration.png` (if captured).
