# Backend third-party notices

`/app/app.jar` contains unmodified dependencies under `BOOT-INF/lib`. Their license and notice
files remain inside the individual JARs. The Apache 2.0 text is in `META-INF/LICENSE` in the
Spring Boot JAR. The EPL 2.0 text is in `licenses/LICENSE-EPL-2.0.txt` in AspectJ Weaver.

## Library sources

The following components are available in source form under EPL-2.0. Download the matching
source archives from Maven Central using the links below.

- [AspectJ Weaver 1.9.27](https://repo.maven.apache.org/maven2/org/aspectj/aspectjweaver/1.9.27/aspectjweaver-1.9.27-sources.jar)
- [Logback Core 1.5.38](https://repo.maven.apache.org/maven2/ch/qos/logback/logback-core/1.5.38/logback-core-1.5.38-sources.jar)
- [Logback Classic 1.5.38](https://repo.maven.apache.org/maven2/ch/qos/logback/logback-classic/1.5.38/logback-classic-1.5.38-sources.jar)
- [Jakarta Annotations 3.0.0](https://repo.maven.apache.org/maven2/jakarta/annotation/jakarta.annotation-api/3.0.0/jakarta.annotation-api-3.0.0-sources.jar)
- [Jakarta Transactions 2.0.1](https://repo.maven.apache.org/maven2/jakarta/transaction/jakarta.transaction-api/2.0.1/jakarta.transaction-api-2.0.1-sources.jar)
- [Angus Mail 2.0.5](https://repo.maven.apache.org/maven2/org/eclipse/angus/angus-mail/2.0.5/angus-mail-2.0.5-sources.jar)
- [Jakarta Mail API 2.1.5](https://repo.maven.apache.org/maven2/jakarta/mail/jakarta.mail-api/2.1.5/jakarta.mail-api-2.1.5-sources.jar)

AspectJ's additional BSD-3-Clause and Apache-1.1 terms are in `LICENSE-AspectJ.adoc` and
`licenses/`. We use the BSD-3-Clause option for Jakarta Persistence and Jakarta Activation.
[Tomcat Embed Core 11.0.30](https://repo.maven.apache.org/maven2/org/apache/tomcat/embed/tomcat-embed-core/11.0.30/tomcat-embed-core-11.0.30-sources.jar)
includes CDDL and EPL schemas in source form under `jakarta/servlet/resources/`.
See its `META-INF/LICENSE`, `META-INF/NOTICE` and the individual schema headers.

## Eclipse Temurin 17.0.21.1+2

The runtime is distributed under GPL-2.0 with the Classpath Exception where specified.
See `/opt/java/openjdk/legal/` for the license, exceptions and third-party notices.
[Download the matching OpenJDK sources](https://github.com/adoptium/temurin17-binaries/releases/download/jdk-17.0.21.1%2B2/OpenJDK17U-jdk-sources_17.0.21.1_2.tar.gz).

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

## [ANTLR Runtime 4.13.2](https://raw.githubusercontent.com/antlr/antlr4/4.13.2/LICENSE.txt)

```text
Copyright (c) 2012-2022 The ANTLR Project. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

1. Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright
notice, this list of conditions and the following disclaimer in the
documentation and/or other materials provided with the distribution.

3. Neither name of copyright holders nor the names of its contributors
may be used to endorse or promote products derived from this software
without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
``AS IS'' AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED.  IN NO EVENT SHALL THE REGENTS OR
CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## [Stripe Java 24.0.0](https://raw.githubusercontent.com/stripe/stripe-java/v24.0.0/LICENSE)

```text
The MIT License

Copyright (c) 2011- Stripe, Inc. (https://stripe.com)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## [Istack Commons Runtime 4.1.2](https://raw.githubusercontent.com/eclipse-ee4j/jaxb-istack-commons/4.1.2/LICENSE.md)

```text
Copyright (c) 2017 Oracle and/or its affiliates. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

  - Redistributions of source code must retain the above copyright
    notice, this list of conditions and the following disclaimer.

  - Redistributions in binary form must reproduce the above copyright
    notice, this list of conditions and the following disclaimer in the
    documentation and/or other materials provided with the distribution.

  - Neither the name of the Eclipse Foundation, Inc. nor the names of its
    contributors may be used to endorse or promote products derived
    from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS
IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
PURPOSE ARE DISCLAIMED.  IN NO EVENT SHALL THE COPYRIGHT OWNER OR
CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```
