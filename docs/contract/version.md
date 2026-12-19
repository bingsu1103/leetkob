# GET /version

Public, no request body or authentication. HTTP 200 returns JSON containing only
`commit`, the full lowercase 40-character Git SHA from the built API. The response
uses `Cache-Control: no-store`. Local builds without a known revision return
`{"commit":null}`. A production API requires a valid build stamp at startup.
The stamp belongs to the built artifact, so fetching a different ref on the host
does not change the running response. [HTTP checks](../../test/release-version.test.ts)
