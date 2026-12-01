# Windows code signing (SignPath)

Windows **Smart App Control** blocks unsigned programs (`WinError 4551`). It checks every exe and
DLL that KLIPS loads, so the release workflow signs the whole set through SignPath. SignPath is free
for open-source projects through the SignPath Foundation.

The release workflow is already set up (`.github/workflows/release.yml`). Signing turns on
**automatically** once the secret and variable below exist. Until then the build stays unsigned,
as before.

## One-time setup

1. **Licence:** SignPath Foundation only accepts projects under an OSI-approved licence (for example
   MIT). Add a `LICENSE` file to the repo.
2. **Apply:** <https://signpath.org/apply> → fill in the project details (repo:
   `https://github.com/Eumennn/Klips`). Approval can take a few days.
3. Once approved, on the SignPath site:
   - **Trusted Build Systems** → add *GitHub.com* and link it to the project.
   - **Project** slug: `Klips` (if you pick a different one, set the GitHub variable `SIGNPATH_PROJECT_SLUG`).
   - **Artifact configurations:** create three, named after the slugs below, and paste in the file contents:
     | slug     | file                                          |
     |----------|-----------------------------------------------|
     | `deps`   | `.signpath/artifact-configurations/deps.xml`   |
     | `helper` | `.signpath/artifact-configurations/helper.xml` |
     | `setup`  | `.signpath/artifact-configurations/setup.xml`  |
   - **Signing policy:** `release-signing` (if different, set the variable `SIGNPATH_POLICY_SLUG`).
   - Create an **API token** for a CI user with *Submitter* permission on the policy.
4. GitHub → repo → Settings → Secrets and variables → Actions:
   - **Secret** `SIGNPATH_API_TOKEN` = the token
   - **Variable** `SIGNPATH_ORGANIZATION_ID` = the organisation ID shown on the SignPath site

## What happens on every release

1. Unsigned third-party binaries (Pillow, FFmpeg, pythonnet, …) are collected by `tools/unsigned_binaries.py`,
   signed, and put back. Only then does PyInstaller bundle them.
2. `KLIPSHelper.exe` is built and signed. The end-to-end test then runs against the **signed** helper.
3. The setup exe is built and signed. The uninstaller is a copy of the setup, so it is signed too.
4. Any file without a valid signature makes the build fail, so an unsigned release never goes out.

If the policy requires manual approval, each release waits for approval on the SignPath site (up to 1 hour).

> If SignPath declines to sign the third-party files (`deps`), the outer exe files will still be
> signed, but under Smart App Control the unsigned DLLs inside can still be blocked. In that case
> the alternative is a paid certificate in your own name (for example Certum Open Source).

## Firefox add-on (Mozilla signing, free)

Firefox and its forks (Zen, LibreWolf, Waterfox, Floorp) only install add-ons signed by Mozilla.

1. Sign in to <https://addons.mozilla.org> with a Firefox account.
2. <https://addons.mozilla.org/developers/addon/api/key/> → **Generate new credentials**.
3. GitHub → Settings → Secrets and variables → Actions → add two **secrets**:
   `AMO_JWT_ISSUER` (the "JWT issuer") and `AMO_JWT_SECRET` (the "JWT secret").

On every release the `firefox` job signs the add-on as *unlisted*: it is not published on the AMO
store, only signed. The job then attaches `KLIPS-Firefox.xpi` and `firefox-updates.json`. Installed
copies update themselves through that JSON file. The site and the setup wizard show the
"Install for Firefox" link as soon as the `.xpi` is in the release.

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by
[SignPath Foundation](https://signpath.org).

- Committers and reviewers: [Eumennn](https://github.com/Eumennn)
- Approvers: [Eumennn](https://github.com/Eumennn)
- Privacy: KLIPS sends no data anywhere except to the video sites themselves; everything runs on
  your own computer (127.0.0.1). The only exception is feedback that you choose to send from the website.
