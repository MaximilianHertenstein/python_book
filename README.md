# Python Book

A Python learning book built with mdBook, interactive quizzes, Pyodide code examples, and PyScript editors.

**📖 View the book:** https://maximilianhertenstein.github.io/python_book/

## Setup

This project uses:
- **mdBook v0.5.4** - for building the book
- **mdbook-quiz v0.5.0** - for interactive quiz support
- **PyScript** - for interactive Python editors
- **Pyodide** - for optional Python code blocks marked with `py-execute`

### Installation

Install the required versions:

```bash
# Install mdBook v0.5.4
cargo install mdbook --version 0.5.4 --locked

# Install mdbook-quiz v0.5.0
cargo install mdbook-quiz --version 0.5.0 --locked
```

## Building

To build the book:

```bash
mdbook build
```

To serve the book locally with live reload:

```bash
mdbook serve
```

The built book will be in the `book/` directory.

## Interactive Code Execution

Python code blocks are highlighted by default. They only receive a play button when
the optional `py-execute` attribute is added to the fence:

````markdown
```python,py-execute
print("Hello, Python!")
```
````

The play button loads Pyodide lazily on its first click. All `py-execute` blocks
on a page share one Python environment. It runs in a Web Worker, so an endless
loop does not freeze the page: while a block runs, the play button becomes a stop
button. Stopping resets all variables on the page. `input()` needs a browser with
WebAssembly stack switching (Chrome 137, Firefox 153, Safari 27 or newer).

Plain `python` blocks remain examples without code execution. For an editor with
syntax highlighting while typing, use PyScript. It is only loaded on pages that
contain such a script:

````markdown
<script type="py-editor" env="klasse">
print("Hello, Python!")
</script>
````

Editors can share state when they use the same `env` name.

## Project Structure

```
src/
├── SUMMARY.md        # Table of contents
├── <topic>/          # One folder per topic, with its text, exercises and images
├── quizzes/          # Quiz files (TOML)
└── book_theme/
    ├── additional.css      # Image and PyScript editor styling
    ├── keyboard-guard.js   # Keeps mdBook shortcuts from firing inside editors
    ├── code-editor.css     # Styling for code-editor.js
    ├── code-editor.js      # Editable code blocks with play button
    ├── mathjax.js          # Loads MathJax on pages with formulas
    ├── runner.css          # Button and output styling for runner.js
    └── runner.js           # py-execute runner; loads PyScript where needed
```

## Styling

The custom theme in `src/book_theme/additional.css` includes:
- PyScript editor styling for readability
- Image styling

`runner.js` and `runner.css` are identical in `python_book`, `jinja_book` and `fastapi_book`; `code-editor.js` and `code-editor.css` also in `http_book`.
Change them in `fastapi_book` and copy them with `sh fastapi_book/scripts/copy-shared.sh`.

## Quizzes

Quizzes are stored in `src/quizzes/` as TOML files and referenced in markdown using `{{#quiz filename.toml}}`. See the [mdbook-quiz documentation](https://github.com/cognitive-engineering-lab/mdbook-quiz) for quiz format and available question types.

## Test

`mdbook build && node tests/browser.mjs` checks the interactive blocks in Firefox (Node 22 or newer). On GitHub the test runs on every push, separately from the deployment.

## GitHub Actions / CI/CD Setup

A deployment workflow is configured in `.github/workflows/deploy.yml` to automatically build and deploy the book. It downloads mdBook and mdbook-quiz, builds the book, and uploads the output for deployment.

