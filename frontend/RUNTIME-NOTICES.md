# Web image third-party notices

The browser bundle's licenses are in `/usr/share/nginx/html/THIRD-PARTY-NOTICES.md`,
served at [THIRD-PARTY-NOTICES.md](/THIRD-PARTY-NOTICES.md).

The web server and its modules retain their notices under `/usr/share/licenses/nginx*/`.
Sources are available for [nginx 1.30.9](https://nginx.org/download/nginx-1.30.9.tar.gz),
[njs 1.0.2](https://github.com/nginx/njs/releases/tag/1.0.2),
[ACME 0.4.2](https://github.com/nginx/nginx-acme/releases/tag/v0.4.2)
and the [packaging scripts](https://github.com/nginx/pkg-oss).

## Alpine Linux

The accompanying GPL, LGPL, MPL and Apache license texts come from the
[SPDX License List](https://github.com/spdx/license-list-data) via Alpine's
`spdx-licenses-text` package ([CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)).
The package's license expression in `alpine.json` determines which versions apply.

`alpine.json` next to this file lists the installed packages, versions, licenses and origins.
For each Alpine package, open `https://github.com/alpinelinux/aports/tree/<commit>/main/<origin>`
using its recorded commit and origin. For community packages use `community` in place of `main`.
The APKBUILD identifies the upstream source archives and checksums. The same directory contains
the patches and build instructions. Alpine also hosts [the source archives](https://distfiles.alpinelinux.org/distfiles/v3.24/).
