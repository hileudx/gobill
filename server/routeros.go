package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"sort"
	"strings"
	"sync"
	"time"
)

type ROSClient struct {
	host           string
	port           int
	user, password string
	timeout        time.Duration
	conn           net.Conn
	buf            bytes.Buffer
	reader         io.Reader
}

func newROS(host string, port int, user, password string, timeout time.Duration) *ROSClient {
	if port == 0 {
		port = 8728
	}
	if timeout == 0 {
		timeout = 5 * time.Second
	}
	return &ROSClient{host: host, port: port, user: user, password: password, timeout: timeout}
}
func (c *ROSClient) disconnect() {
	if c.conn != nil {
		c.conn.Close()
		c.conn = nil
	}
}
func (c *ROSClient) writeLen(n int) error {
	var b []byte
	switch {
	case n < 0x80:
		b = []byte{byte(n)}
	case n < 0x4000:
		b = []byte{byte((n >> 8) | 0x80), byte(n)}
	case n < 0x200000:
		b = []byte{byte((n >> 16) | 0xc0), byte((n >> 8) & 0xff), byte(n)}
	case n < 0x10000000:
		b = []byte{byte((n >> 24) | 0xe0), byte((n >> 16) & 0xff), byte((n >> 8) & 0xff), byte(n)}
	default:
		b = []byte{byte(0xf0), byte((n >> 24) & 0xff), byte((n >> 16) & 0xff), byte((n >> 8) & 0xff), byte(n)}
	}
	_, err := c.conn.Write(b)
	return err
}
func (c *ROSClient) writeWord(w string) error {
	if err := c.writeLen(len(w)); err != nil {
		return err
	}
	if len(w) > 0 {
		_, err := c.conn.Write([]byte(w))
		return err
	}
	return nil
}
func (c *ROSClient) readLen() (int, int, bool, error) {
	b := make([]byte, 1)
	if _, err := io.ReadFull(c.conn, b); err != nil {
		return 0, 0, false, err
	}
	c0 := b[0]
	switch {
	case c0&0x80 == 0:
		return int(c0), 1, true, nil
	case c0&0xc0 == 0x80:
		b2 := make([]byte, 1)
		if _, err := io.ReadFull(c.conn, b2); err != nil {
			return 0, 0, false, err
		}
		return int(c0&0x3f)<<8 | int(b2[0]), 2, true, nil
	case c0&0xe0 == 0xc0:
		b2 := make([]byte, 2)
		if _, err := io.ReadFull(c.conn, b2); err != nil {
			return 0, 0, false, err
		}
		return int(c0&0x1f)<<16 | int(b2[0])<<8 | int(b2[1]), 3, true, nil
	case c0&0xf0 == 0xe0:
		b2 := make([]byte, 3)
		if _, err := io.ReadFull(c.conn, b2); err != nil {
			return 0, 0, false, err
		}
		return int(c0&0x0f)<<24 | int(b2[0])<<16 | int(b2[1])<<8 | int(b2[2]), 4, true, nil
	default:
		b2 := make([]byte, 4)
		if _, err := io.ReadFull(c.conn, b2); err != nil {
			return 0, 0, false, err
		}
		return int(b2[0])<<24 | int(b2[1])<<16 | int(b2[2])<<8 | int(b2[3]), 5, true, nil
	}
}
func (c *ROSClient) readWord() (string, error) {
	n, _, _, err := c.readLen()
	if err != nil {
		return "", err
	}
	if n == 0 {
		return "", nil
	}
	buf := make([]byte, n)
	if _, err := io.ReadFull(c.conn, buf); err != nil {
		return "", err
	}
	return string(buf), nil
}
func (c *ROSClient) talk(words []string) ([]map[string]any, error) {
	if c.conn == nil {
		return []map[string]any{{"!trap": true, "message": "not connected"}}, nil
	}
	c.conn.SetDeadline(time.Now().Add(c.timeout))
	for _, w := range words {
		if err := c.writeWord(w); err != nil {
			return nil, err
		}
	}
	if err := c.writeWord(""); err != nil {
		return nil, err
	}
	var sentences []map[string]any
	cur := map[string]any{}
	for {
		word, err := c.readWord()
		if err != nil {
			return nil, err
		}
		if word == "" {
			if len(cur) > 0 {
				sentences = append(sentences, cur)
			}
			wasEnd := isTrue(cur["!done"]) || isTrue(cur["!trap"]) || isTrue(cur["!fatal"])
			cur = map[string]any{}
			if wasEnd {
				return sentences, nil
			}
		} else if strings.HasPrefix(word, "!") {
			cur[word] = true
		} else if strings.HasPrefix(word, "=") {
			kv := word[1:]
			k, v, _ := strings.Cut(kv, "=")
			cur[k] = v
		} else if strings.HasPrefix(word, ".") {
			k, v, ok := strings.Cut(word, "=")
			if ok {
				cur[k] = v
			} else {
				cur[word] = true
			}
		}
	}
}
func isTrue(v any) bool { b, ok := v.(bool); return ok && b }
func rosTrap(rows []map[string]any) string {
	for _, r := range rows {
		if isTrue(r["!trap"]) || isTrue(r["!fatal"]) {
			return toStr(r["message"])
		}
	}
	return ""
}
func (c *ROSClient) comm(cmd string, params map[string]string, keys []string) ([]map[string]any, error) {
	words := []string{cmd}
	for _, k := range keys {
		v := params[k]
		if strings.HasPrefix(k, "?") || strings.HasPrefix(k, ".") {
			words = append(words, k+"="+v)
		} else {
			words = append(words, "="+k+"="+v)
		}
	}
	return c.talk(words)
}
func (c *ROSClient) commMap(cmd string, params map[string]string) ([]map[string]any, error) {
	keys := make([]string, 0, len(params))
	for k := range params {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return c.comm(cmd, params, keys)
}
func (c *ROSClient) connect() bool {
	conn, err := net.DialTimeout("tcp", net.JoinHostPort(c.host, fmt.Sprint(c.port)), c.timeout)
	if err != nil {
		return false
	}
	c.conn = conn
	resp, err := c.talk([]string{"/login", "=name=" + c.user, "=password=" + c.password})
	if err != nil || len(resp) == 0 {
		c.disconnect()
		return false
	}
	last := resp[len(resp)-1]
	if _, ok := last["ret"]; ok {
		c.disconnect()
		return false
	} // legacy gagal persis TS
	ok := !isTrue(last["!trap"]) && !isTrue(last["!fatal"])
	if !ok {
		c.disconnect()
	}
	return ok
}
func routerROS(r map[string]any, timeout time.Duration) *ROSClient {
	port := int(toInt64(r["api_port"]))
	if port == 0 {
		port = 8728
	}
	return newROS(toStr(r["ip_address"]), port, toStr(r["api_username"]), toStr(r["api_password"]), timeout)
}
func testMikrotik(r map[string]any) bool {
	api := routerROS(r, 5*time.Second)
	ok := api.connect()
	if ok {
		_, _ = api.comm("/system/identity/print", map[string]string{}, nil)
		api.disconnect()
	}
	return ok
}

type pppProfileCache struct {
	mu       sync.Mutex
	at       time.Time
	profiles []string
	source   string
	errStr   string
	count    int
}

var pppProfileCacheInst pppProfileCache
var pppProfileCacheTTL = 45 * time.Second

func getMikrotikPppProfiles(ctx context.Context) (profiles []string, source string, errStr string, routerCount int) {
	// Cache 45 dtk: halaman Paket tidak lagi menembak semua router tiap dibuka.
	pppProfileCacheInst.mu.Lock()
	if pppProfileCacheInst.at.Year() > 1 && time.Since(pppProfileCacheInst.at) < pppProfileCacheTTL {
		cp, cs, ce, cc := pppProfileCacheInst.profiles, pppProfileCacheInst.source, pppProfileCacheInst.errStr, pppProfileCacheInst.count
		pppProfileCacheInst.mu.Unlock()
		return cp, cs, ce, cc
	}
	pppProfileCacheInst.mu.Unlock()
	routers, _ := queryAll(ctx, "SELECT * FROM routers ORDER BY id DESC")
	routerCount = len(routers)
	set := map[string]bool{}
	var sources []string
	var lastErr string
	for _, raw := range routers {
		router := decryptRouter(raw)
		api := routerROS(router, 5*time.Second)
		ok := false
		func() {
			defer func() {
				if e := recover(); e != nil {
					lastErr = fmt.Sprint(e)
				}
			}()
			ok = api.connect()
		}()
		if !ok {
			api.disconnect()
			continue
		}
		func() {
			defer api.disconnect()
			res, err := api.comm("/ppp/profile/print", map[string]string{}, nil)
			if err != nil {
				lastErr = err.Error()
				return
			}
			added := 0
			for _, row := range res {
				if row != nil && toStr(row["name"]) != "" && !isTrue(row["!trap"]) && !isTrue(row["!fatal"]) {
					set[toStr(row["name"])] = true
					added++
				}
			}
			if added > 0 {
				s := toStr(router["lokasi_site"])
				if s == "" {
					s = toStr(router["ip_address"])
				}
				sources = append(sources, s)
			}
		}()
	}
	if len(set) == 0 && routerCount == 0 {
		lastErr = "Belum ada router yang dikonfigurasi."
	}
	profiles = make([]string, 0, len(set))
	for k := range set {
		profiles = append(profiles, k)
	}
	sort.Strings(profiles)
	src := strings.Join(sources, ", ")
	pppProfileCacheInst.mu.Lock()
	pppProfileCacheInst.profiles, pppProfileCacheInst.source, pppProfileCacheInst.errStr, pppProfileCacheInst.count, pppProfileCacheInst.at = profiles, src, lastErr, routerCount, time.Now()
	pppProfileCacheInst.mu.Unlock()
	return profiles, src, lastErr, routerCount
}

var errNotConnected = errors.New("not connected")
var _ = errNotConnected
