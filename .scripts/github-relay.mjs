// 临时排障用：本机 DNS 把 github.com 解析到不可用地址，
// 这里开一个只监听 127.0.0.1 的 CONNECT 转发，把 github.com 固定到可用 IP（多 IP 依次回退）。
import http from "node:http";
import net from "node:net";

const IPS = ["20.205.243.166", "20.27.177.113", "140.82.113.3", "140.82.112.4"];
const PORT = 8899;

const log = (...a) => console.log(new Date().toISOString(), ...a);

function connectWithFallback(host, port, index = 0) {
  return new Promise((resolve, reject) => {
    if (index >= IPS.length) return reject(new Error("all upstream ips failed"));
    const socket = net.connect(Number(port), IPS[index]);
    const onError = (err) => {
      socket.removeListener("connect", onConnect);
      socket.destroy();
      log(`upstream ${IPS[index]} failed: ${err.code || err.message}, fallback`);
      connectWithFallback(host, port, index + 1).then(resolve, reject);
    };
    const onConnect = () => {
      socket.removeListener("error", onError);
      log(`upstream ${IPS[index]} connected for ${host}:${port}`);
      resolve(socket);
    };
    socket.once("error", onError);
    socket.once("connect", onConnect);
  });
}

const server = http.createServer((_req, res) => {
  res.writeHead(405);
  res.end();
});

server.on("connect", async (req, client, head) => {
  const [host, port = "443"] = String(req.url).split(":");
  client.on("error", () => {});
  try {
    const upstream = await connectWithFallback(host, port);
    upstream.on("error", (err) => {
      log(`upstream error: ${err.code || err.message}`);
      client.destroy();
    });
    client.on("error", () => upstream.destroy());
    client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (head.length) upstream.write(head);
    upstream.pipe(client);
    client.pipe(upstream);
  } catch (err) {
    log(`connect failed: ${err.message}`);
    client.destroy();
  }
});

server.on("clientError", (_err, socket) => socket.destroy());

server.listen(PORT, "127.0.0.1", () => log(`relay listening on 127.0.0.1:${PORT}`));
