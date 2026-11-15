# Contributing

Thank you for folding with us. Two rules come before everything: the paper rule (every motion the
engine makes is one a sheet of paper can make: faces rotate about creases they share, nothing
scales, nothing flies, nothing passes through anything) and the rights rule below.

```bash
npm install
npm run verify        # typecheck, tests, build, release check
npm run play          # the playground, http://localhost:5173
```

Node 24 or newer. Commits are conventional (`add: ...`, `fix: ...`, `docs: ...`).

## Adding a named fold

See the README, "Contributing a named fold": draw it in `docs/study/01-how-paper-folds.md` first,
then the code, its test and its line in `docs/api/core.md`, in the same commit.

## Adding a model

A model of the library is one script, `models/<name>.orkami.json` ([docs/api/script.md](docs/api/script.md)),
and nothing else: no engine code.

1. **State that the model is traditional, or attach the designer's permission.** A model is
   traditional when a source that marks credits marks it so (origami.guide's "Copyright:
   Traditional", Gilad's database, the Public Paperfolding History Project naming no
   originator); put that source in the script's `library.references`. A model by a named designer
   needs their written permission, named in `library.permission` with `traditional: false`. A
   model whose origin is uncertain counts as credited.
2. **Write it in your own words.** Captions, landmarks and fold lines are yours; take only facts
   from a source (the order of steps, which move a step is). No photos, diagrams, instruction
   text or crease-pattern files.
3. **Write the script**, with its `library` entry (`kind`, `base`, `moves`, `steps`, `difficulty`,
   `traditional`, `references`), and fold it step by step in the playground's Script page.
4. **Run `npm run models`**: it checks the entry against the steps and writes `models/index.json`,
   the core's copy of the scripts and the model's still in `docs/img/library/`.
5. **Run `npm run verify`**: the library suite folds the model from the square and back and checks
   every frame (rigid, joined, nothing passing through, flat where a step ends flat).
6. Open the playground's Library page and watch it fold both ways.

The details, the catalogue and the models that are not in yet (and why) are in
[docs/library.md](docs/library.md).
