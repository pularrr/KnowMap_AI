const { createCanvas } = require("@napi-rs/canvas");
const fs = require("fs");

const canvas = createCanvas(900, 400);
const ctx = canvas.getContext("2d");
ctx.fillStyle = "#ffffff";
ctx.fillRect(0, 0, 900, 400);
ctx.fillStyle = "#000000";
ctx.font = "42px sans-serif";
ctx.fillText("KnowMap Test", 60, 90);
ctx.font = "32px sans-serif";
ctx.fillText("The mean is: (x1 + x2) / 2", 60, 170);
ctx.fillText("The median is less sensitive to outliers", 60, 240);
ctx.fillText("Verify the result against a known example", 60, 310);
const png = canvas.toBuffer("image/png");
fs.writeFileSync("test-image.png", png);
console.log("image created, bytes:", png.length);
