const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const rider = read("app/js/screens/rider.js");
const driver = read("app/js/screens/driver.js");
const css = read("app/css/app.css");

test("rider live ride screen shows the trip code the driver must enter (both sides stay in step)", () => {
  assert.ok(/pinRequired/.test(driver) && /askCode/.test(driver), "driver asks for the code");
  assert.ok(/class: "pincard"/.test(rider) && /r\.pin\b/.test(rider), "rider screen must show the code");
  assert.ok(/\.pincard\b/.test(css));
});

test("rider live ride screen has the trip chat and the quick action row", () => {
  assert.ok(/import \{[^}]*\bchatSheet\b[^}]*\bunreadChat\b[^}]*\} from "\.\/common\.js"/.test(rider));
  assert.ok(/chatSheet\(id, "passenger"\)/.test(rider));
  assert.ok(/class: "qrow"/.test(rider) && /\.qrow\b/.test(css) && /\.qa\b/.test(css));
  assert.ok(/\(r\.chat \|\| \[\]\)\.length/.test(rider), "screen redraws when a new message arrives");
});

test("rider live ride screen draws the route line on the map", () => {
  assert.ok(/\/geo\/route\?fromLat=/.test(rider));
});

test("driver request card shows what the driver earns and the fair-price tag, and the counter sheet shows the fair-price meter", () => {
  const d = fs.readFileSync(path.join(__dirname, "..", "app/js/screens/driver.js"), "utf8");
  assert.ok(/class: "reqcard"/.test(d) && /earnsYou/.test(d) && /driverEarns/.test(d));
  assert.ok(/priceStepper\(\{ value: price, min: r\.band\.min, max: r\.band\.max, fair,/.test(d));
});

test("driver job screen speaks to the driver (go to pickup, wait, drive), not the rider's wording", () => {
  const d = fs.readFileSync(path.join(__dirname, "..", "app/js/screens/driver.js"), "utf8");
  assert.ok(/jobGoPickup/.test(d) && /jobWait/.test(d) && /jobDrive/.test(d));
  assert.ok(!/class: "status", style: "margin-bottom:14px" \}, h\("span", \{ class: "pulse" \}\), t\("status_" \+ r\.status\)\),\s*mapBtn/.test(d));
});
