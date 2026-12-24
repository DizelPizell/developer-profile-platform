package main

import (
	"fmt"
	"log"
	"net/http"
)

func main() {
	http.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		fmt.Fprint(w, "<!doctype html><title>sample-multistage</title><h1>sample-multistage</h1>")
	})
	log.Fatal(http.ListenAndServe(":8000", nil))
}
