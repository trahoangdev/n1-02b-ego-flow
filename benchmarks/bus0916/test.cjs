const { chromium } = require("../../frontend/node_modules/@playwright/test");
const assert = require("node:assert/strict");
const [url, folder, out] = process.argv.slice(2);
(async () => {
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1360, height: 940 },
    });
    const errors = [],
      requests = [];
    page.on("pageerror", (e) => {
      console.log(e.message);
      errors.push(e);
    });
    page.setDefaultTimeout(9000);
    await page.goto(url, { waitUntil: "networkidle" });
    await page.waitForSelector("#methods button");
    const txt = (s) => page.innerText(s);
    assert.match(await txt("#methods"), /74,7%/);
    await page.click("#methods button:nth-child(3)");
    assert.match(await txt("#detail"), /10,7%/);
    await page.selectOption("#plan", "extra");
    assert.match(await txt("#detail"), /85,4%/);
    await page.selectOption("#plan", "base");
    await page.click("#queue button");
    await page.click("#detail button");
    assert.match(await txt("#detail"), /chưa xem/);
    await page.reload({ waitUntil: "networkidle" });
    await page.screenshot({ path: out + "/report.png", fullPage: true });
    await page.click("#lab");
    page.on("request", (r) => requests.push(r.url()));
    await page.setInputFiles("#folder", folder);
    await page.waitForSelector("#scene canvas");
    await page.waitForTimeout(500);
    assert.match(await txt("#status"), /41 frame/);
    await page.dblclick("#scene canvas", { position: { x: 410, y: 250 } });
    await page.click("#set");
    await page.click("#timeline button:nth-child(11)");
    await page.click("#set");
    await page.click("#timeline button:nth-child(7)");
    assert.match(await txt("#info"), /Nội suy/);
    await page.click("#timeline button:nth-child(6)");
    await page.fill("#fields input:first-of-type >> nth=0", "-10");
    await page.click("#set");
    await page.click("#timeline button:nth-child(7)");
    const linear = await page.locator("#fields input").first().inputValue();
    await page.selectOption("#method", "D");
    assert.notEqual(
      await page.locator("#fields input").first().inputValue(),
      linear,
    );
    assert(!/Không đọc/.test(await txt("#status")));
    await page.click("#focus");
    await page.click("#orbit");
    await page.screenshot({ path: out + "/label.png", fullPage: true });
    const dl = page.waitForEvent("download");
    await page.click("#download");
    const rows = JSON.parse(
      require("fs").readFileSync(await (await dl).path()),
    ).rows;
    assert.equal(rows.length, 11);
    assert.equal(rows[6].source, "interpolated");
    assert.deepEqual(
      requests.filter((r) => /^https?:/.test(r)),
      [],
    );
    await page.reload({ waitUntil: "networkidle" });
    await page.click("#lab");
    await page.setInputFiles("#folder", folder);
    await page.waitForSelector("#scene canvas");
    assert.match(await txt("#info"), /Mốc đã/);
    page.on("dialog", (d) => d.accept());
    await page.click("#undo");
    assert.match(await txt("#info"), /Box mẫu/);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click("#report");
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS report, QC, local scan load, edit, interpolation, download, no upload, reload, removal, mobile",
    );
  } finally {
    await browser.close();
  }
})();
