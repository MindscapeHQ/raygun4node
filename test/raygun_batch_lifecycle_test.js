const { test } = require("tap");
const { exec } = require("child_process");
const http = require("http");
const { EventEmitter } = require("events");
const {
  RaygunBatchTransport,
  MAX_MESSAGES_IN_BATCH,
} = require("../lib/raygun.batch");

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

test("flushing a full batch does not send an empty batch afterwards", async (t) => {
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
    interval: 1000,
    httpOptions: { apiKey: "example!", useSSL: false },
  });
  t.teardown(() => transport.stopProcessing());

  // Queue exactly one full batch, which flushes immediately
  await Promise.all(
    Array.from({ length: MAX_MESSAGES_IN_BATCH }, () =>
      transport.send({ message: "{}" }),
    ),
  );

  // Wait long enough for the batch timer to fire again on the empty queue
  await new Promise((resolve) => setTimeout(resolve, 1500));

  t.equal(requests.length, 1, "exactly one bulk request is sent");
  t.equal(requests[0].path, "/entries/bulk");
  t.equal(
    JSON.parse(requests[0].body).length,
    MAX_MESSAGES_IN_BATCH,
    "the single request carries the full batch",
  );
});
