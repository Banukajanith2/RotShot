# RotShot audio files

Every sound the game uses lives in this folder. The default files are simple
synthesised sounds made by `npm run sounds` (see `scripts/generate-sounds.js`).
They are free to use, and you can replace any of them with your own.

## Using your own sounds

1. Put your file in this folder (`public/audio/`).
2. Either give it exactly the same name as the file it replaces (for example
   overwrite `shoot.wav`), or keep your own name (for example `shoot.mp3`)
   and change that one line in the `SOUND_FILES` manifest at the top of
   `src/audio.js`.

Any format the browser can decode works: `.mp3`, `.ogg`, `.wav`, `.m4a`.

A missing or broken file never breaks the game. That sound just stays silent,
and the browser console shows a single warning listing the missing files.

Note: running `npm run sounds` again overwrites the default `.wav` files in this folder.

## Expected files

| Sound name      | Default file        | When it plays |
| --------------- | ------------------- | ------------- |
| `shoot`         | `shoot.wav`         | Every gunshot (slight random pitch). In PvP, other players' shots get quieter with distance. |
| `zombieHit`     | `zombieHit.wav`     | A bullet hits a zombie that survives (slight random pitch). |
| `zombieDie`     | `zombieDie.wav`     | A zombie is killed. |
| `zombieRise`    | `zombieRise.wav`    | A zombie climbs out of the ground on screen (slight random pitch). |
| `playerHurt`    | `playerHurt.wav`    | A zombie bites you. |
| `coin`          | `coin.wav`          | You pick up a coin. |
| `upgrade`       | `upgrade.wav`       | You buy an upgrade in the shop. |
| `levelStart`    | `levelStart.wav`    | A level begins (with the "Level N" banner). |
| `levelComplete` | `levelComplete.wav` | The last zombie of a level dies. |
| `gameOver`      | `gameOver.wav`      | You die in single player. |
| `pvpHit`        | `pvpHit.wav`        | A bullet hits a player in PvP (slight random pitch). |
| `pvpKill`       | `pvpKill.wav`       | A player is killed in PvP. |
| `respawn`       | `respawn.wav`       | You respawn in PvP. |
| `uiClick`       | `uiClick.wav`       | Any menu button click. |
| `matchWin`      | `matchWin.wav`      | A PvP match ends (someone reached the kill target). |
| `musicMenu`     | `musicMenu.wav`     | Looping music on the main menu and in lobbies. |
| `musicSolo`     | `musicSolo.wav`     | Looping music during single player. |
| `musicPvp`      | `musicPvp.wav`      | Looping music during a PvP match. |

Music tracks loop forever, so for your own music pick files that loop cleanly.
Browsers block sound until the first click or key press, so music starts then.
Press **M** or use the corner button to mute; the setting is remembered.
