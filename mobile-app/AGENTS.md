# Android

Work in `mobile-app/` with the Android SDK and JDK 17. Use `.\gradlew.bat` on Windows. The debug emulator
reaches the host API at `http://10.0.2.2:8080/api`. Check `app/build.gradle.kts` for build-specific
settings.

## Changes

- Under `app/src/main/java/com/fitness/app/`, trace calls from Compose screens through the ViewModel and
  repository to Retrofit's `ApiService`. Match serialized DTO names and optional fields to the Kotlin
  backend.
- Keep screen state in the ViewModel using `StateFlow`. Follow the existing repository `Result` handling
  for success and failure. Update `Routes` and `FitnessNavHost` together for navigation changes.
- Use `TokenManager`, `AuthInterceptor` and `TokenAuthenticator` for sessions. Preserve the single retry
  after refresh and sign-out on refresh failure.
- Keep English, Czech and Slovak strings in sync under `app/src/main/res/` in `values`, `values-cs` and
  `values-sk`.

## Verification

Run `./gradlew :app:testDebugUnitTest :app:assembleDebug` for JVM tests and a debug build. When
instrumented tests are present, run `./gradlew :app:connectedDebugAndroidTest` on a test device or
emulator. Check affected client and admin flows on the device when changing UI or navigation.

Save MCP screenshots under `../claudeScreenshot/` relative to this module. Inspect the saved files as
needed and keep them out of commits.
