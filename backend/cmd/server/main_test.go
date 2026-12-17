package main

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestConfig(t *testing.T) {
	t.Setenv("PORT", "")
	t.Setenv("LOG_LEVEL", "")
	t.Setenv("HTTP_ADDR", "")
	t.Setenv("SHUTDOWN_TIMEOUT", "")
	if c, err := loadConfig(); err != nil || c.addr != ":8080" || c.shutdownTimeout != 10*time.Second {
		t.Fatal(c, err)
	}
	t.Setenv("HTTP_ADDR", "127.0.0.1:9090")
	t.Setenv("SHUTDOWN_TIMEOUT", "250ms")
	if c, err := loadConfig(); err != nil || c.addr != "127.0.0.1:9090" || c.shutdownTimeout != 250*time.Millisecond {
		t.Fatal(c, err)
	}
	for _, v := range []string{"0", "-1s", "bad"} {
		t.Setenv("SHUTDOWN_TIMEOUT", v)
		if _, err := loadConfig(); err == nil {
			t.Errorf("accepted %q", v)
		}
	}
}

func TestListenFailure(t *testing.T) {
	t.Setenv("HTTP_ADDR", "invalid")
	t.Setenv("SHUTDOWN_TIMEOUT", "1s")
	t.Setenv("LOG_LEVEL", "")
	c, err := loadConfig()
	if err != nil {
		t.Fatal(err)
	}
	if err := run(c, slog.Default()); err == nil {
		t.Fatal("expected invalid address error")
	}
}

func TestShutdown(t *testing.T) {
	for _, timeout := range []time.Duration{3 * time.Second, 20 * time.Millisecond} {
		t.Run(timeout.String(), func(t *testing.T) {
			ln, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			draining := make(chan struct{})
			srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				cancel()
				select {
				case <-draining:
				case <-r.Context().Done():
					return
				}
				if timeout == 20*time.Millisecond {
					<-r.Context().Done()
					return
				}
				io.WriteString(w, "finished")
			})}
			srv.RegisterOnShutdown(func() { close(draining) })
			done := make(chan error, 1)
			go func() { done <- serve(ctx, srv, ln, timeout) }()
			client := http.Client{Timeout: 5 * time.Second}
			resp, err := client.Get("http://" + ln.Addr().String())
			if resp != nil {
				defer resp.Body.Close()
			}
			select {
			case serveErr := <-done:
				if timeout == 20*time.Millisecond {
					if !errors.Is(serveErr, context.DeadlineExceeded) || err == nil {
						t.Fatalf("server %v, client %v", serveErr, err)
					}
					return
				}
				if serveErr != nil || err != nil {
					t.Fatalf("server %v, client %v", serveErr, err)
				}
				body, err := io.ReadAll(resp.Body)
				if err != nil || string(body) != "finished" {
					t.Fatalf("body %q, error %v", body, err)
				}
			case <-time.After(5 * time.Second):
				t.Fatal("server did not stop")
			}
		})
	}
}

func TestServerEnvironment(t *testing.T) {
	t.Setenv("SHUTDOWN_TIMEOUT", "")
	for _, tc := range []struct {
		name, addr, port, level, wantAddr string
		wantLevel                         slog.Level
	}{
		{"defaults", "", "", "", ":8080", slog.LevelInfo},
		{"minimum", "", "1", "DEBUG", ":1", slog.LevelDebug},
		{"maximum", "", "65535", "Info", ":65535", slog.LevelInfo},
		{"override", "127.0.0.1:9090", "3000", "wArN", "127.0.0.1:9090", slog.LevelWarn},
		{"override ignores invalid port", ":4000", "bad", "error", ":4000", slog.LevelError},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("HTTP_ADDR", tc.addr)
			t.Setenv("PORT", tc.port)
			t.Setenv("LOG_LEVEL", tc.level)
			c, err := loadConfig()
			if err != nil || c.addr != tc.wantAddr || c.logLevel != tc.wantLevel {
				t.Fatalf("config %+v, err %v", c, err)
			}
		})
	}
}

func TestInvalidServerEnvironment(t *testing.T) {
	for _, tc := range []struct{ key, value string }{
		{"PORT", "0"}, {"PORT", "-1"}, {"PORT", "65536"}, {"PORT", "1.5"}, {"PORT", "abc"},
		{"LOG_LEVEL", "trace"}, {"LOG_LEVEL", "info+1"},
	} {
		t.Run(tc.key+"="+tc.value, func(t *testing.T) {
			t.Setenv("HTTP_ADDR", "")
			t.Setenv("SHUTDOWN_TIMEOUT", "")
			t.Setenv("PORT", "")
			t.Setenv("LOG_LEVEL", "")
			t.Setenv(tc.key, tc.value)
			if _, err := loadConfig(); err == nil || !strings.Contains(err.Error(), tc.key) {
				t.Fatalf("unexpected error: %v", err)
			}
		})
	}
}

func TestConfiguredLogLevel(t *testing.T) {
	t.Setenv("LOG_LEVEL", "WARN")
	t.Setenv("HTTP_ADDR", ":8080")
	t.Setenv("SHUTDOWN_TIMEOUT", "")
	c, err := loadConfig()
	if err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	logger := newLogger(&buf, c.logLevel)
	logger.Debug("debug")
	logger.Info("info")
	if buf.Len() != 0 {
		t.Fatalf("unexpected output %s", buf.String())
	}
	logger.Warn("warning")
	if !strings.Contains(buf.String(), `"level":"WARN"`) {
		t.Fatal(buf.String())
	}
}
