package main

import (
	"fmt"
	"os"
	"time"
)

type config struct {
	addr            string
	shutdownTimeout time.Duration
}

func loadConfig() (config, error) {
	c := config{addr: os.Getenv("HTTP_ADDR"), shutdownTimeout: 10 * time.Second}
	if c.addr == "" {
		c.addr = ":8080"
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
