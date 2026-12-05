# Phone install state: one Eagle Eye app per Pixel

Closes #10564 (utopia-models/fleet).

Readback taken 2026-12-05 over adb (`pm list packages`, `dumpsys package`):

| Phone | Eagle Eye apps | Version | Last update | Legacy apps |
|---|---|---|---|---|
| Pixel 10 (100.101.35.113) | `com.utopia.eagleeye` | 4.0.0 | 2026-12-03 15:52 | none. Three Chrome web-app installs removed (webapk af7f9b56aadb909ba, a4c65cebc189b3e43, a83a79b61425cd460, installed 10-26, 11-10, 11-19) |
| Pixel 11 Pro (100.68.238.116) | `com.utopia.eagleeye` | 4.0.0 | 2026-12-04 17:12 | none |

`ai.utopiamodels.hub` is not installed on either phone.

Not verified here: the app-drawer and open-on-Active screenshots, and silent-notification behaviour.

<!-- proof -->
`adb -s <phone> shell pm list packages | grep -E "eagleeye|webapk|ai.utopiamodels.hub$"` returns only `package:com.utopia.eagleeye` on both phones.
