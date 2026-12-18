package main

// Backend Turso (libSQL) lewat SQL over HTTP (/v2/pipeline, Hrana HTTP v2).
// ponytail: karena Turso kompatibel SQLite, semua SQL aplikasi tetap dialek SQLite
// (ILIKE -> LIKE otomatis); hanya lapisan eksekusi queryAll/queryOne/queryExec/
// txExecAll/txExec yang diarahkan ke HTTP. Upgrade ke driver libsql native bila
// latensi HTTP mulai terasa (butuh dependensi baru + embed/replica sync).
import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

var (
	// tursoURL/tursoToken pindah ke dbConn (per-tenant). Ini client HTTP bersama.
	tursoHTTP = &http.Client{Timeout: 30 * time.Second}
)

type tursoValue struct {
	Type   string          `json:"type"`
	Value  json.RawMessage `json:"value,omitempty"`
	Base64 *string         `json:"base64,omitempty"`
}

type tursoStmt struct {
	SQL      string       `json:"sql"`
	Args     []tursoValue `json:"args,omitempty"`
	WantRows bool         `json:"want_rows,omitempty"`
}

type tursoReq struct {
	Type  string     `json:"type"`
	Stmt  *tursoStmt `json:"stmt,omitempty"`
	SQL   string     `json:"sql,omitempty"`
	Baton string     `json:"baton,omitempty"`
}

type tursoCol struct {
	Name string `json:"name"`
}

type tursoResult struct {
	Cols             []tursoCol     `json:"cols"`
	Rows             [][]tursoValue `json:"rows"`
	AffectedRowCount int            `json:"affected_row_count"`
	LastInsertRowid  *string        `json:"last_insert_rowid"`
}

type tursoStreamResp struct {
	Type     string         `json:"type"`
	Response *tursoRespBody `json:"response,omitempty"`
	Error    *tursoError    `json:"error,omitempty"`
}

type tursoRespBody struct {
	Type   string       `json:"type"`
	Result *tursoResult `json:"result,omitempty"`
}

type tursoError struct {
	Message string `json:"message"`
	Code    string `json:"code"`
}

type tursoPipelineReq struct {
	Baton    string     `json:"baton,omitempty"`
	Requests []tursoReq `json:"requests"`
}

type tursoPipelineResp struct {
	Baton   *string           `json:"baton"`
	Results []tursoStreamResp `json:"results"`
}

// tursoEnabled: kompatibilitas — true bila koneksi default ber-modus Turso.
func tursoEnabled() bool { return defaultConn.turso() }

// tursoBaseURL normalisasi input operator: libsql://x atau turso://x -> https://x;
// https://x tetap; trailing slash dibuang. Token wajib ada (fail-fast di openDB).
func tursoBaseURL(raw string) string {
	s := strings.TrimSpace(raw)
	for _, p := range []string{"libsql://", "turso://"} {
		if strings.HasPrefix(s, p) {
			s = "https://" + strings.TrimPrefix(s, p)
			break
		}
	}
	return strings.TrimRight(s, "/")
}

// tursoTextValue: teks/integer dikirim sebagai JSON string (presisi), float sebagai number.
func tursoTextValue(s string) json.RawMessage {
	b, _ := json.Marshal(s)
	return b
}

func tursoValueString(v json.RawMessage) string {
	if len(v) == 0 {
		return ""
	}
	var s string
	if err := json.Unmarshal(v, &s); err == nil {
		return s
	}
	return string(v) // number mentah (float)
}

func tursoArg(v any) tursoValue {
	switch x := v.(type) {
	case nil:
		return tursoValue{Type: "null"}
	case string:
		s := x
		return tursoValue{Type: "text", Value: tursoTextValue(s)}
	case []byte:
		s := string(x)
		return tursoValue{Type: "text", Value: tursoTextValue(s)}
	case bool:
		n := "0"
		if x {
			n = "1"
		}
		return tursoValue{Type: "integer", Value: tursoTextValue(n)}
	case int:
		s := strconv.FormatInt(int64(x), 10)
		return tursoValue{Type: "integer", Value: tursoTextValue(s)}
	case int32:
		s := strconv.FormatInt(int64(x), 10)
		return tursoValue{Type: "integer", Value: tursoTextValue(s)}
	case int64:
		s := strconv.FormatInt(x, 10)
		return tursoValue{Type: "integer", Value: tursoTextValue(s)}
	case uint64:
		s := strconv.FormatUint(x, 10)
		return tursoValue{Type: "integer", Value: tursoTextValue(s)}
	case float32:
		return tursoValue{Type: "float", Value: json.RawMessage(strconv.FormatFloat(float64(x), 'g', -1, 32))}
	case float64:
		return tursoValue{Type: "float", Value: json.RawMessage(strconv.FormatFloat(x, 'g', -1, 64))}
	case time.Time:
		s := x.Format("2006-01-02 15:04:05")
		return tursoValue{Type: "text", Value: tursoTextValue(s)}
	default:
		s := plainVal(x)
		switch n := s.(type) {
		case string:
			return tursoValue{Type: "text", Value: tursoTextValue(n)}
		case int64:
			vv := strconv.FormatInt(n, 10)
			return tursoValue{Type: "integer", Value: tursoTextValue(vv)}
		case float64:
			return tursoValue{Type: "float", Value: json.RawMessage(strconv.FormatFloat(n, 'g', -1, 64))}
		case nil:
			return tursoValue{Type: "null"}
		default:
			vv := fmt.Sprint(n)
			return tursoValue{Type: "text", Value: tursoTextValue(vv)}
		}
	}
}

func tursoDecode(v tursoValue) any {
	switch v.Type {
	case "null", "":
		return nil
	case "integer":
		if len(v.Value) == 0 {
			return nil
		}
		n, _ := strconv.ParseInt(tursoValueString(v.Value), 10, 64)
		return n
	case "float":
		if len(v.Value) == 0 {
			return nil
		}
		f, _ := strconv.ParseFloat(tursoValueString(v.Value), 64)
		return f
	case "blob":
		if v.Base64 != nil {
			return *v.Base64
		}
		if len(v.Value) > 0 {
			return tursoValueString(v.Value)
		}
		return ""
	default: // text
		if len(v.Value) == 0 {
			return ""
		}
		return tursoValueString(v.Value)
	}
}

// tursoPipeline jalankan requests pada satu koneksi (baton diteruskan bila ada).
// Mengembalikan hasil execute per-request (urut sama seperti requests execute).
func tursoPipeline(ctx context.Context, c *dbConn, baton string, reqs []tursoReq) (*tursoPipelineResp, error) {
	body, err := json.Marshal(tursoPipelineReq{Baton: baton, Requests: reqs})
	if err != nil {
		return nil, err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.tursoURL+"/v2/pipeline", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Authorization", "Bearer "+c.tursoToken)
	httpReq.Header.Set("Content-Type", "application/json")
	resp, err := tursoHTTP.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 32<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("turso HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	var out tursoPipelineResp
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("turso decode: %w (body: %s)", err, string(raw))
	}
	return &out, nil
}

func tursoExecOne(ctx context.Context, c *dbConn, sqlText string, params []any) (*tursoResult, error) {
	args := make([]tursoValue, 0, len(params))
	for _, p := range params {
		args = append(args, tursoArg(p))
	}
	want := true
	resp, err := tursoPipeline(ctx, c, "", []tursoReq{
		{Type: "execute", Stmt: &tursoStmt{SQL: toSQLite(sqlText), Args: args, WantRows: want}},
		{Type: "close"},
	})
	if err != nil {
		return nil, err
	}
	for _, r := range resp.Results {
		if r.Error != nil {
			return nil, fmt.Errorf("turso SQL: %s (%s)", r.Error.Message, r.Error.Code)
		}
		if r.Response != nil && r.Response.Result != nil {
			return r.Response.Result, nil
		}
	}
	return nil, fmt.Errorf("turso: hasil kosong")
}

func tursoQueryAll(ctx context.Context, c *dbConn, sqlText string, params ...any) ([]map[string]any, error) {
	res, err := tursoExecOne(ctx, c, sqlText, params)
	if err != nil {
		return nil, err
	}
	out := make([]map[string]any, 0, len(res.Rows))
	for _, row := range res.Rows {
		m := make(map[string]any, len(res.Cols))
		for i, c := range res.Cols {
			if i < len(row) {
				m[c.Name] = tursoDecode(row[i])
			} else {
				m[c.Name] = nil
			}
		}
		out = append(out, m)
	}
	return out, nil
}

func tursoQueryExec(ctx context.Context, c *dbConn, sqlText string, params ...any) (ExecResult, error) {
	res, err := tursoExecOne(ctx, c, sqlText, params)
	if err != nil {
		return ExecResult{}, err
	}
	var lid int64
	if res.LastInsertRowid != nil {
		lid, _ = strconv.ParseInt(*res.LastInsertRowid, 10, 64)
	}
	return ExecResult{LastInsertID: lid, Changes: int64(res.AffectedRowCount)}, nil
}

// tursoTxExecAll: semua statement dalam satu pipeline BEGIN..COMMIT pada koneksi yang sama.
func tursoTxExecAll(ctx context.Context, c *dbConn, sqls [][]any) ([]int64, error) {
	reqs := make([]tursoReq, 0, len(sqls)+3)
	reqs = append(reqs, tursoReq{Type: "execute", Stmt: &tursoStmt{SQL: "BEGIN"}})
	for _, item := range sqls {
		if len(item) == 0 {
			continue
		}
		sqlText, _ := item[0].(string)
		args := make([]tursoValue, 0, len(item)-1)
		for _, p := range item[1:] {
			args = append(args, tursoArg(p))
		}
		reqs = append(reqs, tursoReq{Type: "execute", Stmt: &tursoStmt{SQL: toSQLite(sqlText), Args: args}})
	}
	reqs = append(reqs, tursoReq{Type: "execute", Stmt: &tursoStmt{SQL: "COMMIT"}})
	reqs = append(reqs, tursoReq{Type: "close"})
	resp, err := tursoPipeline(ctx, c, "", reqs)
	if err != nil {
		return nil, err
	}
	out := make([]int64, 0)
	idx := 0               // 0=BEGIN, lalu statement user, terakhir COMMIT
	total := len(reqs) - 1 // tanpa close
	for _, r := range resp.Results {
		if r.Error != nil {
			// Rollback eksplisit pada koneksi yang sama (baton masih hidup karena
			// pipeline di atas ditutup setelah COMMIT; bila error terjadi sebelum
			// COMMIT, server belum commit) — jangan andalkan close membatalkan tx.
			if resp.Baton != nil && *resp.Baton != "" {
				_, _ = tursoPipeline(ctx, c, *resp.Baton, []tursoReq{
					{Type: "execute", Stmt: &tursoStmt{SQL: "ROLLBACK"}},
					{Type: "close"},
				})
			}
			return nil, fmt.Errorf("turso tx: %s (%s)", r.Error.Message, r.Error.Code)
		}
		if r.Response != nil && r.Response.Result != nil {
			if idx > 0 && idx < total-1 {
				out = append(out, int64(r.Response.Result.AffectedRowCount))
			}
			idx++
		}
	}
	for len(out) < len(sqls) {
		out = append(out, 0)
	}
	return out, nil
}

func tursoTxExec(ctx context.Context, c *dbConn, sqls [][]any) error {
	_, err := tursoTxExecAll(ctx, c, sqls)
	return err
}

func tursoHealth(ctx context.Context, c *dbConn) error {
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodGet, c.tursoURL+"/health", nil)
	if err != nil {
		return err
	}
	httpReq.Header.Set("Authorization", "Bearer "+c.tursoToken)
	resp, err := tursoHTTP.Do(httpReq)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("turso /health HTTP %d", resp.StatusCode)
	}
	return nil
}

// tursoSeq: jalankan banyak statement SQL mentah (tanpa args) dalam satu koneksi.
func tursoSeq(ctx context.Context, c *dbConn, sqls []string) error {
	reqs := make([]tursoReq, 0, len(sqls)+1)
	for _, s := range sqls {
		reqs = append(reqs, tursoReq{Type: "execute", Stmt: &tursoStmt{SQL: toSQLite(s)}})
	}
	reqs = append(reqs, tursoReq{Type: "close"})
	resp, err := tursoPipeline(ctx, c, "", reqs)
	if err != nil {
		return err
	}
	for _, r := range resp.Results {
		if r.Error != nil {
			return fmt.Errorf("turso seq: %s (%s)", r.Error.Message, r.Error.Code)
		}
	}
	return nil
}

var _ = os.Getenv
