# Sonne Systems

[sonnesystems.com](https://sonnesystems.com) is the public site for Sonne Systems, an independent research and engineering studio founded by [Aman Agarwal](https://github.com/9aman-og). Contact [aman@sonnesystems.com](mailto:aman@sonnesystems.com).

## Product and research pages

| Page | What visitors can do |
| --- | --- |
| [Lyfe ecosystem](https://sonnesystems.com/ventures.html) | Explore the workspace, Aero, Connect and Aerodeck. |
| [Lyfe](https://sonnesystems.com/lyfe/) | Keep notes and tasks, open Aero and choose which sources to share. Guest work stays in the current browser. |
| [Lyfe Connect](https://sonnesystems.com/lyfe/connect.html) | Record contacts and follow-ups. The contact list is local to the browser. |
| [Aerodeck](https://sonnesystems.com/aerodeck/) | Sketch, undo, redo and export a PNG. |
| [Devices](https://sonnesystems.com/devices/) | Inspect the R02 glasses CAD model, switch design views and open the original engineering releases. |
| [Research](https://sonnesystems.com/research.html) | Read evaluations and their limits. The EEG results use public recordings. |
| [2πarc](https://sonnesystems.com/2piarc/) | Review world-model work and the Rex-WM Micro release. |
| [Downloads](https://sonnesystems.com/downloads/) | Open software, fit kits and source packages at their release addresses. |
| [Manuscripts](https://sonnesystems.com/papers.html) | Search the archive and open protected papers locally with the correct key. |

## Local development

Serve the repository root so absolute asset links work. No frontend build step is required.

```sh
python -m http.server 4180
```

Open http://localhost:4180/. Shared navigation, motion and type live under `assets/sonne-home/`. Keep the company mark in `assets/SonneSystemsCompanyLogo.svg` distinct from the Lyfe product mark in `assets/lyfe.svg`.

The CAD viewer reads `assets/engineering/glasses.mesh`, a compressed mesh derived from the R02 fit model. Rotate with a pointer or the arrow keys. Zoom with a pinch, slider or +/- keys. Hardware pages describe mechanical design. Record the dataset, evaluation method and limits alongside any measured result.

The public pages load independently of `backend/`. The Lyfe account service is separate. Keep credentials and plaintext manuscripts out of the repository. The reader in `js/papers.js` decrypts protected papers in the browser.

## Verification and deployment

```sh
python scripts/checks.py
python -m unittest discover -s scripts -p 'test_renew_pages_certificate.py'
node lyfe/aero-core.test.js
node lyfe/cloud.test.js
(cd backend && python -m pytest -q)
```

Test navigation, reduced motion, the device controls, guest storage and drawing at both phone and desktop widths. The Pages source is the root of `main` in [9aman-og/sonne-systems-web](https://github.com/9aman-og/sonne-systems-web). See [deployment and certificate checks](docs/DEPLOYMENT.md).
