// Prüft Python-Blöcke, PyScript und Formeln: mdbook build && node tests/browser.mjs
import { testBook } from './firefox.mjs';

await testBook(async ({ open, inPage, until, setCode, clickButton }) => {
  const BLOCK = 'code.py-execute';
  const output = () => document.querySelector('.py-output').textContent;
  const runCode = async (code) => {
    await setCode(BLOCK, code);
    await clickButton(BLOCK, 'Ausführen');
  };

  // Alle Blöcke einer Seite teilen sich die Variablen.
  await open('variablen/variablen.html');
  await runCode('x = 20\nprint("Hallo")\nx + 1');
  await until(/^Hallo\n21\n$/, output);
  await runCode('x * 2');
  await until(/^40\n$/, output);
  await runCode('print("vorher")\n1 / 0');
  await until(/^vorher\nFile "<exec>", line 2[^]*ZeroDivisionError/, output);

  await inPage(() => { window.prompt = () => 'Ada'; });
  await runCode('name = input("Name? ")\nprint("Servus " + name)');
  await until(/^Name\? Ada\nServus Ada\n$/, output);

  await runCode('while True:\n    pass');
  await until(/Berechne/, output);
  await clickButton(BLOCK, 'Stoppen');
  await until(/Gestoppt/, output);
  await runCode('x');
  await until(/NameError/, output);

  await open('weitere_listenfunktionen/weitere_listenfunktionen.html');
  await inPage(() => document.querySelectorAll('.buttons [title^="Ausführen"]').forEach((button) => button.click()));
  await until(/^\['Alex', 'Nino'\]\n\|\[5, 3\]\n\|File "<exec>", line 2[^]*ValueError[^|]*\|\[\]\n$/, () => [...document.querySelectorAll('.py-output')].map((e) => e.textContent).join('|'));

  await open('ausgabe_mit_print/ausgabe_mit_print.html');
  await until(/true/, () => Boolean(document.querySelector('.py-editor-run-button')));

  await open('funktionen/funktionen.html');
  await until(/true/, () => Boolean(document.querySelector('mjx-container')));
});
