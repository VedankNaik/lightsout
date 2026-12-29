# Dropping the write of the legacy `limitRetries` field

`watch` keeps writing `limitRetries` beside `autoRetries`.

## Why this is out of scope

A sealed test (`src/limit-retry.sealed.test.ts`) asserts that a retried Task record holds `limitRetries`. Sealed tests are reserved: agents must not edit them. Removing the write means changing a sealed test to save a single line, and the extra field does no harm.

## Prior requests

- #135: "watch: stop writing the legacy limitRetries field"
