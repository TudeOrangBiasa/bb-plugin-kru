package main

import (
	"bytes"
	"encoding/json"
	"os"
	"strings"
	"testing"
)

type fixture struct {
	Name     string          `json:"name"`
	Cmd      string          `json:"cmd"`
	Input    json.RawMessage `json:"input"`
	Expected json.RawMessage `json:"expected"`
}

// canonical decodes with UseNumber and re-marshals (map keys sorted) so
// comparisons are semantic for objects but exact for strings inside.
func canonical(raw []byte) (string, error) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var v any
	if err := dec.Decode(&v); err != nil {
		return "", err
	}
	// encoding/json marshals maps with sorted keys and preserves
	// json.Number tokens, so this canonicalizes object key order.
	out, err := json.Marshal(v)
	if err != nil {
		return "", err
	}
	return string(out), nil
}

func TestParityFixtures(t *testing.T) {
	data, err := os.ReadFile("testdata/fixtures.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixtures []fixture
	if err := json.Unmarshal(data, &fixtures); err != nil {
		t.Fatal(err)
	}
	if len(fixtures) < 200 {
		t.Fatalf("only %d fixtures, want >=200", len(fixtures))
	}
	failures := 0
	for _, f := range fixtures {
		out, code := run(f.Cmd, f.Input)
		var expObj struct {
			Error string `json:"__error__"`
		}
		isErr := json.Unmarshal(f.Expected, &expObj) == nil && expObj.Error != ""
		if isErr {
			var got struct {
				Error string `json:"error"`
			}
			_ = json.Unmarshal(out, &got)
			if code != 1 || got.Error != expObj.Error {
				t.Errorf("%s (%s): want error %q, got code=%d out=%s", f.Name, f.Cmd, expObj.Error, code, out)
				failures++
			}
			continue
		}
		if code != 0 {
			t.Errorf("%s (%s): want success, got code=%d out=%s", f.Name, f.Cmd, code, out)
			failures++
			continue
		}
		gotC, err1 := canonical(out)
		wantC, err2 := canonical(f.Expected)
		if err1 != nil || err2 != nil {
			t.Errorf("%s: canonicalize err %v %v", f.Name, err1, err2)
			failures++
			continue
		}
		if gotC != wantC {
			t.Errorf("%s (%s):\n got %s\nwant %s", f.Name, f.Cmd, truncate(gotC, 400), truncate(wantC, 400))
			failures++
		}
	}
	if failures > 0 {
		t.Fatalf("%d parity failures", failures)
	}
}

func truncate(s string, n int) string {
	if len(s) > n {
		return s[:n] + "..."
	}
	return s
}

func TestUnknownCommand(t *testing.T) {
	_, code := run("nope", []byte("{}"))
	if code != 2 {
		t.Fatalf("code=%d want 2", code)
	}
}

func TestRowToBotBatchOrderAndEmpty(t *testing.T) {
	in := []byte(`[{"id":"b2","name":"Two","emoji":"x","instructions":"","provider_id":"p","model":"m","status":"published","created_at":22,"updated_at":23},{"id":"b1","name":"One","emoji":"y","instructions":"","provider_id":"p","model":"m","status":"draft","created_at":11,"updated_at":12}]`)
	out, code := run("row-to-bot-batch", in)
	if code != 0 {
		t.Fatalf("code=%d out=%s", code, out)
	}
	var bots []struct {
		ID        string  `json:"id"`
		CreatedAt float64 `json:"createdAt"`
	}
	if err := json.Unmarshal(out, &bots); err != nil {
		t.Fatalf("decode batch out: %v (%s)", err, out)
	}
	if len(bots) != 2 || bots[0].ID != "b2" || bots[0].CreatedAt != 22 || bots[1].ID != "b1" || bots[1].CreatedAt != 11 {
		t.Fatalf("batch order/content wrong: %s", out)
	}
	// Batch of one weird row mirrors single rowToBot: no throw, defaults.
	out, code = run("row-to-bot-batch", []byte(`[{}]`))
	if code != 0 {
		t.Fatalf("weird row batch code=%d out=%s", code, out)
	}
	var weird []map[string]any
	if err := json.Unmarshal(out, &weird); err != nil || len(weird) != 1 {
		t.Fatalf("weird row batch out=%s err=%v", out, err)
	}
	out, code = run("row-to-bot-batch", []byte(`[]`))
	if code != 0 || string(out) != `[]` {
		t.Fatalf("empty batch code=%d out=%s", code, out)
	}
	// Malformed top level fails the whole batch.
	if _, code := run("row-to-bot-batch", []byte(`{"rows":[]}`)); code != 2 {
		t.Fatalf("wrapped batch code=%d want 2", code)
	}
}

func TestStdinLimit(t *testing.T) {
	old := stdinLimitBytes
	stdinLimitBytes = 16
	defer func() { stdinLimitBytes = old }()
	for _, tc := range []struct {
		cmd string
		in  string
	}{
		{"row-to-bot-batch", `[{"id":"0123456789"}]`},
		{"row-to-bot", `{"row":{"id":"0123456789abcdef"}}`},
		{"sort-chats", `{"chats":[{"x":"0123456789"}]}`},
	} {
		out, code := run(tc.cmd, []byte(tc.in))
		if code != 1 {
			t.Fatalf("%s oversize code=%d want 1 out=%s", tc.cmd, code, out)
		}
		var obj map[string]string
		if err := json.Unmarshal(out, &obj); err != nil || !strings.Contains(obj["error"], "stdin exceeds") {
			t.Fatalf("%s oversize out=%s want domain error shape", tc.cmd, out)
		}
		if strings.HasPrefix(string(out), "[") {
			t.Fatalf("%s oversize produced partial batch stdout: %s", tc.cmd, out)
		}
	}
	// Input at exactly the limit is accepted (subject to decode).
	stdinLimitBytes = int64(len(`{"subPath":"bot_1/thr_9"}`))
	if _, code := run("parse-route", []byte(`{"subPath":"bot_1/thr_9"}`)); code != 0 {
		t.Fatalf("at-limit parse-route code=%d want 0", code)
	}
}

func TestBinaryShapeViaRun(t *testing.T) {
	// Spot-check the exact stdout contract for one routing case.
	out, code := run("parse-route", []byte(`{"subPath":"bot_1/thr_9"}`))
	if code != 0 || string(out) != `{"view":"chat","botId":"bot_1","threadId":"thr_9"}` {
		t.Fatalf("got code=%d out=%s", code, out)
	}
}
