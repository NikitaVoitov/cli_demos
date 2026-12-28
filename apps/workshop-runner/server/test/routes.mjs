// Loaded before the runner in tests: connects "host:port" from TEST_ROUTES to a local port, so real host names can be used.
import net from "node:net";
import tls from "node:tls";
import { syncBuiltinESMExports } from "node:module";

const routes = JSON.parse(process.env.TEST_ROUTES);
for (const module of [net, tls]) {
  const { connect } = module;
  module.connect = function (options, ...rest) {
    const { host, port } = options;
    if (!host || host === "localhost") return connect.call(this, options, ...rest);
    return connect.call(this, { ...options, host: "localhost", port: routes[`${host}:${port || 443}`] ?? 1 }, ...rest);
  };
}
syncBuiltinESMExports();
