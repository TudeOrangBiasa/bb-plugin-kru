# bots-core

Go port of the bb-plugin-bots pure core (slice 1, from the verified spike in
`swarm-checkup/spike-bots-go/`). One JSON object on stdin, return value as
JSON on stdout, per subcommand. Only `row-to-bot` and `sort-chats` are wired
into the plugin today (see `lib/gocore.ts`); the other subcommands are parity
evidence from the spike and stay unwired.

```sh
bash scripts/build-go.sh      # writes ../../bin/bots-core (CGO_ENABLED=0, static)
go test ./...                 # 220 TS-parity fixtures in testdata/
echo '{"subPath":"bot_1/thr_9"}' | ../../bin/bots-core parse-route
../../bin/bots-core row-to-bot < sample-row-request.json
```

Domain errors (TS `throw` sites) print `{"error":"..."}` and exit 1.
Unknown command / bad input exits 2. The binary spawns nothing, reads no
files, and has no service loop.
