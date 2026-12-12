# Contributing to ICAI Batch Monitor

Thanks for your interest in improving **ICAI Batch Monitor**! Contributions across code, UI polish, bug fixes, and documentation are welcome.

## Ways to Contribute
- **Report bugs** or **request features** using the [GitHub Issue Templates](https://github.com/KPadol/icai-batch-monitor/issues/new/choose).
- **Questions or ideas:** Start a thread in [GitHub Discussions](https://github.com/KPadol/icai-batch-monitor/discussions).
- **Submit Pull Requests** for parser resilience, UI accessibility, or test coverage.

## Local Setup

```bash
git clone https://github.com/KPadol/icai-batch-monitor.git
cd icai-batch-monitor
npm install
npm run lint
npm test
npm run dev
```

Prerequisites:
- Node.js `>= 22.0.0` (see `.nvmrc`)
- Code formatting follows [`.editorconfig`](./.editorconfig)

## Branch & PR Workflow
1. Fork the repository and create a branch from `main` (e.g., `feat/city-filter` or `fix/viewstate-retry`).
2. Keep changes focused and ensure `npm run lint` and `npm test` pass locally.
3. Open a Pull Request against `main` using the PR template.

## Commit Style & Versioning
- Follow [Conventional Commits](https://www.conventionalcommits.org/):
  - `feat: add course filter for weekend MCS`
  - `fix: handle empty GridView HTML response`
  - `docs: update Wrangler setup steps`
  - `test: cover multi-profile diff matching`
- Releases follow [Semantic Versioning](https://semver.org/).
- Pull requests are reviewed by a maintainer and squash-merged after CI passes.

## Issue Labels
- `bug`, `enhancement`, `documentation`
- `good first issue`, `help wanted`
- `needs-triage`, `dependencies`
