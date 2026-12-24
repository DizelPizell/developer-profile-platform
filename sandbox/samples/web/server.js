const http = require("node:http");

let visits = 0;
http
  .createServer((_req, res) => {
    visits += 1;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(`<!doctype html><title>sample-web</title><h1>sample-web</h1><p>visits: ${visits}</p>`);
  })
  .listen(process.env.PORT || 3000, "0.0.0.0");
