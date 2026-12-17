# Stacks

A citation manager that keeps your library in a plain folder: one JSON file per paper, Markdown notes, and the PDFs beside them. Browse it as a table or walk its pixel-art shelves, read and highlight PDFs, and let AI agents work with the same folder. Stacks is the companion to [OpenTex](https://github.com/AustinHouston/OpenTex).

## Download

| | |
| --- | --- |
| **Mac** with Apple silicon (M1 or newer) | [Stacks-mac-apple-silicon.dmg](https://github.com/AustinHouston/Stacks/releases/latest/download/Stacks-mac-apple-silicon.dmg) |
| **Mac** with an Intel processor | [Stacks-mac-intel.dmg](https://github.com/AustinHouston/Stacks/releases/latest/download/Stacks-mac-intel.dmg) |
| **Windows**, installs just for you | [Stacks-windows-setup.exe](https://github.com/AustinHouston/Stacks/releases/latest/download/Stacks-windows-setup.exe) |
| **Windows**, no install | [Stacks-windows-portable.zip](https://github.com/AustinHouston/Stacks/releases/latest/download/Stacks-windows-portable.zip) |
| **Linux** (64-bit Intel/AMD) | [Stacks-linux.AppImage](https://github.com/AustinHouston/Stacks/releases/latest/download/Stacks-linux.AppImage) |

## Installing

No administrator rights are needed on any of them.

### Mac

Not sure which Mac you have? Apple menu → **About This Mac**: "Chip: Apple M…" means Apple silicon, "Processor: … Intel" means Intel.

1. Open the **.dmg** and drag **Stacks** to **Applications** (or to your Desktop or Documents folder; it runs from anywhere).
2. Open Stacks. The first time, macOS says it can't verify the developer. Click **Done**.
3. Open **System Settings → Privacy & Security**, scroll down to the message about Stacks, and click **Open Anyway**. You only do this once.

### Windows

- **Installer:** double-click **Stacks-windows-setup.exe**. If Windows says *"Windows protected your PC"*, click **More info → Run anyway**.
- **Portable:** right-click the zip → **Properties**, tick **Unblock**, then **Extract All** and double-click **Stacks.exe**.

### Linux

Make **Stacks-linux.AppImage** executable (`chmod +x Stacks-linux.AppImage`), then double-click it.

## Building from source

```bash
npm ci
npm run dev        # run the app
npm test           # unit tests
npm run e2e        # end-to-end checks against the real app
npm run dist:dir   # build the app into dist/ without an installer
```

Releases are built by GitHub Actions when a version tag is pushed (`git tag v0.1.0 && git push origin v0.1.0`); see `.github/workflows/release.yml`.
