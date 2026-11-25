# Interactive Questionnaire

A static, framework-free questionnaire built with HTML, CSS and vanilla JavaScript. Every piece of text and every question comes from [`questions.json`](questions.json), so you can change the content without touching any code.

```text
questionnaire/
├── index.html       Page shell (background shapes + the #app card)
├── style.css        Theme variables, layout, animations
├── script.js        Rendering, navigation, option behaviors
├── questions.json   All content and configuration
└── README.md
```

---

## 1. Run it locally

The page loads `questions.json` with `fetch()`. Browsers block this for pages opened straight from disk (`file://`), so serve the folder with any static server:

```bash
cd questionnaire

# Python 3
python3 -m http.server 8000

# or Node.js
npx serve .
```

Then open <http://localhost:8000>. Editors such as VS Code (Live Server extension) work too.

Deploying is just copying the five files to any static host (GitHub Pages, Netlify, S3, and so on).

If the JSON can't be loaded, the page shows an error screen with a **Try again** button. If you opened it via `file://`, the error screen says so.

---

## 2. Edit questions and options

Everything lives in `questions.json`.

### Top-level fields

| Field | Type | Description |
|---|---|---|
| `websiteTitle` | string | Browser tab title |
| `welcomeTitle` | string | Heading of the welcome screen |
| `welcomeDescription` | string | Text under the heading |
| `startButtonText` | string | Start button label |
| `progressIndicator` | boolean | Show or hide the progress bar |
| `fallingHearts` | boolean | Optional. Hearts dropping in the background (default `false`) |
| `transition` | string | `slide` (default), `fade`, `zoom`, `flip` or `none` |
| `transitionDuration` | number | Optional. Transition length in ms (0–1500, default 260) |
| `backButtonText` | string | Optional. Back button label (default `Back`) |
| `questionCounterText` | string | Optional. Counter template (default `Question {current} of {total}`) |
| `questions` | array | The questions (see below) |
| `completion` | object | `title`, `description`, `buttonText` |

### Question

```json
{
  "id": 1,
  "question": "Your question text",
  "type": "single-choice",
  "options": [ /* 1 or more options */ ]
}
```

- `id`: unique identifier. Answers are stored as `{ [questionId]: optionId }`.
- `type`: only `single-choice` is supported at the moment.
- Each question can have any number of options.

### Option

```json
{ "id": "A", "text": "Label shown on the button", "behavior": "normal" }
```

### Robustness

- Missing or invalid fields fall back to built-in defaults.
- Questions without text or without valid options are skipped, and a warning is written to the console.
- Unknown behaviors become `normal`.
- If every option of a question is `disabled`, they are all enabled so the user can't get stuck.
- If no valid question remains, the error screen is shown.
- All text is inserted as plain text, never HTML.

---

## 3. Button behaviors

Set `"behavior"` on any option.

| Behavior | What it does |
|---|---|
| `normal` | Standard clickable button. |
| `runaway` | Hops to a random free spot in the viewport when the mouse gets close or when it is pressed, tapped or activated by keyboard. It never lands on the other options, the title or the progress bar. By default it can **never** be selected. |
| `disabled` | Shown greyed out, can't be selected or focused. |
| `changeText` | The label cycles through `text` and `alternateTexts`. Mouse: changes on hover. Keyboard: changes on focus. Touch: the first tap changes the text, the next tap selects. |

### Extra optional properties

```json
{
  "id": "B",
  "text": "No",
  "behavior": "runaway",
  "maxEscapes": 4
}
```

- `maxEscapes` (runaway, optional): how many times the button may run away before it gives up. After that it returns to its place and works as a normal button. If omitted, the button never gives up, so keep at least one other selectable option in the question.

```json
{
  "id": "B",
  "text": "No",
  "behavior": "runaway",
  "alert": {
    "afterClicks": 5,
    "title": "Not that easily!",
    "text": "I will not give up, try again.",
    "buttonText": "Okay"
  }
}
```

- `alert` (runaway, optional): shows a [SweetAlert2](https://sweetalert2.github.io/) popup on every `afterClicks`-th click or tap on the button (default 5). SweetAlert2 is loaded from a CDN in `index.html`. If it can't load, a native `alert()` is used instead.

```json
{
  "id": "C",
  "text": "Maybe",
  "behavior": "changeText",
  "alternateTexts": ["Still maybe", "Okay, select me"]
}
```

- `alternateTexts` (changeText): the extra labels to cycle through.

Runaway tuning (trigger distance, cooldown, margins) is in the `RUNAWAY` constant near the top of the behaviors section in `script.js`.

### Adding a new behavior

Behaviors are plain functions registered in the `BEHAVIORS` object in `script.js`:

```js
BEHAVIORS.shake = ({ button }) => ({
  beforeSelect() {           // optional; return false to cancel the selection
    button.animate([{ translate: '-6px' }, { translate: '6px' }], { duration: 80, iterations: 4 });
    return true;
  },
});
```

Then use `"behavior": "shake"` in the JSON.

---

## 4. Add more questions

Append an object to the `questions` array. No JavaScript changes are needed:

```json
{
  "id": 4,
  "question": "Another question?",
  "type": "single-choice",
  "options": [
    { "id": "A", "text": "First",  "behavior": "normal" },
    { "id": "B", "text": "Second", "behavior": "normal" },
    { "id": "C", "text": "Third",  "behavior": "normal" },
    { "id": "D", "text": "Fourth", "behavior": "disabled" }
  ]
}
```

To remove or reorder questions, delete or move them in the array. The counter and progress bar adapt automatically.

### Reading the answers

When the last question is answered, the page fires a DOM event you can listen for, for example to send the result somewhere:

```js
document.addEventListener('questionnaire:complete', (e) => {
  console.log(e.detail.answers); // { "1": "A", "2": "C", "3": "B" }
});
```

---

## 5. Customize the visual theme

All colours, radii, shadows and timings are CSS variables at the top of [`style.css`](style.css):

```css
:root {
  --bg-1: #ffd9e8;  --bg-2: #dce6ff;  --bg-3: #d3f5e8;  --bg-4: #fff0c7; /* gradient */
  --primary: #6a5ae0;  --primary-2: #9b5de5;  --accent: #ff8fb8;           /* buttons, progress */
  --text: #2b2750;  --card-bg: rgba(255,255,255,.78);
  --radius-card: 28px;  --radius-btn: 16px;
  --font: ui-rounded, "Nunito", "Segoe UI", system-ui, sans-serif;
}
```

- **Background shapes**: the `.shape-*` rules (size, position, colour, speed through `--dur`). Add or remove `<span class="shape ...">` elements in `index.html`.
- **Transitions**: set `"transition"` and `"transitionDuration"` in the JSON. To add your own transition, define `entering` and `leaving` animations under a new `[data-transition="name"]` selector in `style.css` and add the name to the `TRANSITIONS` array in `script.js`.
- **Fonts**: set `--font`. For a web font, add your own `@font-face` or `<link>` in `index.html`.

---

## Accessibility and behavior notes

- Fully keyboard operable: Tab, Enter and Space, with visible focus rings. Focus moves to the heading of each new screen, which is announced by screen readers.
- The progress bar uses `role="progressbar"`, and option groups use `role="group"` and `aria-pressed`.
- `prefers-reduced-motion` disables transitions and decorative animation.
- Double clicks can't skip a question, because input is locked while an answer is submitted or a transition runs.
- The back button restores earlier selections. From question 1 it returns to the welcome screen.
- Restart clears all answers and progress.
