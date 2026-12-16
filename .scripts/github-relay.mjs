// 临时排障用：本机 DNS 把 github.com 解析到不可用地址，
// 这里开一个只监听 127.0.0.1 的 CONNECT 转发，把 github.com 固定到可用 IP。
import http from "node:http";
import net from "node:net";

const UPSTREAM = { "github.com": "20.205.243.166" };
const PORT = 8899;

const server = http.createServer((_req, res) => {
  res.writeHead(405);
  res.end();
});

server.on("connect", (req, client, head) => {
  const [host, port = "443"] = String(req.url).split(":");
  const target = UPSTREAM[host] ?? host;
  const upstream = net.connect(Number(port), target, () => {
    client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (head.length) upstream.write(head);
    upstream.pipe(client);
    client.pipe(upstream);
  });
  upstream.on("error", () => client.destroy());
  client.on("error", () => upstream.destroy());
});

server.listen(PORT, "127.0.0.1", () => console.log(`relay listening on 127.0.0.1:${PORT}`));
