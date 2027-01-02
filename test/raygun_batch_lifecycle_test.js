const { test } = require("tap");
const { exec } = require("child_process");
const http = require("http");
const { EventEmitter } = require("events");
const { RaygunBatchTransport } = require("../lib/raygun.batch");

test("batch transport doesn't keep processes alive", async (t) => {
  await new Promise((resolve, reject) => {
    const process = exec(
      "node test/fixtures/batch_lifecycle.js",
      (error, stdout, stderr) => {
        if (error) {
          console.log(stdout);
          console.error(stderr);
          return reject(error);
        }

        t.equal(process.exitCode, 0);
        resolve();
      },
    );
  });
});

test("batch transport flushes after the configured interval", async (t) => {
  const requests = [];
  const originalRequest = http.request;
  http.request = (options, callback) => {
    const request = new EventEmitter();
    let body = "";
    request.write = (data) => {
      body += data.toString();
    };
    request.setTimeout = () => {};
    request.destroy = () => {};
    request.end = () => {
      requests.push({ path: options.path, body });
      callback({ statusCode: 202 });
    };
    return request;
  };
  t.teardown(() => {
    http.request = originalRequest;
  });

  const transport = new RaygunBatchTransport({
    interval: 100,
    httpOptions: { apiKey: "example!", useSSL: false },
  });
  t.teardown(() => transport.stopProcessing());

  const sendPromise = transport.send({ message: "{}" });

  // The configured interval is 100ms. Wait well past it, but well before
  // the previously hard-coded 1000ms delay: the batch must already be sent.
  await new Promise((resolve) => setTimeout(resolve, 500));

  t.equal(
    requests.length,
    1,
    "batch is flushed after the configured interval, not a hard-coded delay",
  );
  t.equal(requests[0].path, "/entries/bulk");

  await sendPromise;
});
