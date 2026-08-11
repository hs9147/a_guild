# Browser sandbox deployment assets

`seccomp_profile.json` is pinned byte-for-byte from the Playwright `v1.61.1` release used by `apps/browser-sandbox` and its Docker image:

- Source: <https://github.com/microsoft/playwright/blob/v1.61.1/utils/docker/seccomp_profile.json>
- Upstream license: Apache-2.0

Keep the package, runtime image, renderer ID, and seccomp profile on the same Playwright release when upgrading.
