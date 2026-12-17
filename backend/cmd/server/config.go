package main

import (
	"fmt"
	"log/slog"
	"os"
	"strconv"
	"strings"
	"time"
)

type config struct {
	logLevel        slog.Level
	addr            string
	shutdownTimeout time.Duration
}

func loadConfig() (config, error) {
	c := config{addr: os.Getenv("HTTP_ADDR"), shutdownTimeout: 10 * time.Second}
	if c.addr == "" {
		port := os.Getenv("PORT")
		if port == "" {
			port = "8080"
		}
		n, err := strconv.ParseUint(port, 10, 16)
		if err != nil || n == 0 {
			return config{}, fmt.Errorf("PORT must be an integer from 1 to 65535, got %q", port)
		}
		c.addr = fmt.Sprintf(":%d", n)
	}
	switch raw := strings.ToLower(os.Getenv("LOG_LEVEL")); raw {
	case "", "info":
		c.logLevel = slog.LevelInfo
	case "debug":
		c.logLevel = slog.LevelDebug
	case "warn":
		c.logLevel = slog.LevelWarn
	case "error":
		c.logLevel = slog.LevelError
	default:
		return config{}, fmt.Errorf("LOG_LEVEL must be debug, info, warn or error, got %q", raw)
	}
	if raw := os.Getenv("SHUTDOWN_TIMEOUT"); raw != "" {
		d, err := time.ParseDuration(raw)
		if err != nil || d <= 0 {
			return config{}, fmt.Errorf("SHUTDOWN_TIMEOUT must be a positive duration, got %q", raw)
		}
		c.shutdownTimeout = d
	}
	return c, nil
}
