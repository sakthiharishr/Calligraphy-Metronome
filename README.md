# Calligraphy Metronome

A rhythm-racing game told as a visual-novel / manga story. Open `index.html` in any browser (no build step or server).

## Story: "The Lantern Scroll"
The Inkwell House in Fudeyama has three days to write the giant Lantern Scroll with its repaired Metronome Rig. Apprentice **Suzu Hanae**, old **Master Haku**, the strict Guild examiner **Ren Aoyama** and the metronome spirit **Tick** keep it in time. Each chapter opens with a title card and dialogue scenes (speech bubbles, narration scrolls, brush SFX) that teach the next mechanic.

| # | Chapter | New idea |
|---|---|---|
| 一 | First Stroke | Slide the weight into the gold band |
| 二 | Two Hands, Two Tempos | Every lane keeps its own tempo |
| 三 | The Great Blot | Weave between wandering ink |
| 四 | Midnight Cadence | One shared beat, fast cycling blots |
| 五 | The Master's Scroll | Four lanes, one shared heartbeat, relentless blots |

Before each level a **briefing** card explains the challenge (lanes, tempo rules, blots, tips); press Enter or Space to begin.

Stars per chapter: cleared, few blots hit, time left. Clearing a chapter unlocks the next; progress is saved in the browser.

## Controls
`◀ ▶` slide weight · `Shift` fine · `▲ ▼` lane · `Enter`/click next line · `S` skip story · `Esc` pause · `R` retry · `L` chapters · `M` mute · `1`–`5` pick a scroll on the menu.

## Files
`index.html` (page + screens), `style.css`, `script.js` (game + story engine; dialogue lives in `STORY`, `ENDING` and `LOSE`).
Fonts: Yuji Boku and Zen Maru Gothic (Google Fonts, SIL OFL); they fall back to system fonts offline.
