import qrCode from "qrcode-generator";

const toolIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function parseVehicleToolId(value) {
  return typeof value === "string" && toolIdPattern.test(value) ? value.toLowerCase() : null;
}

export function vehicleToolUrl(id) {
  const validId = parseVehicleToolId(id);
  if (!validId) throw new Error("Ungültige Werkzeug-ID.");
  return `https://zeiterfassung-rho.vercel.app/#/bus-inventar?w=${validId}`;
}

export function drawVehicleLabel(canvas, { id, name, busName, printBus = true }) {
  // 127 dots of ink on 24 mm tape; leave the printer's built-in tape margins intact.
  canvas.width = 520;
  canvas.height = 127;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Etikett konnte nicht gezeichnet werden.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000";
  const qr = qrCode(0, "M");
  qr.addData(vehicleToolUrl(id));
  qr.make();
  const modules = qr.getModuleCount();
  const dot = Math.floor(canvas.height / (modules + 8));
  if (dot < 2) throw new Error("Der QR-Code passt nicht aufs Band.");
  const size = (modules + 8) * dot;
  const top = Math.floor((canvas.height - size) / 2);
  const x = 4;
  for (let row = 0; row < modules; row += 1) {
    for (let col = 0; col < modules; col += 1) {
      if (qr.isDark(row, col)) ctx.fillRect(x + (col + 4) * dot, top + (row + 4) * dot, dot, dot);
    }
  }

  const textX = x + size + 8;
  const textWidth = canvas.width - textX - 10;
  const font = (px) => `700 ${px}px Arial, sans-serif`;
  let px = 31;
  let lines;
  function wrap(text) {
    const rows = [];
    let line = "";
    for (const word of text.split(/\s+/u)) {
      if (line && ctx.measureText(`${line} ${word}`).width > textWidth) { rows.push(line); line = ""; }
      if (ctx.measureText(word).width > textWidth) {
        for (const char of word) {
          if (ctx.measureText(line + char).width > textWidth) { rows.push(line); line = ""; }
          line += char;
        }
      } else {
        line += line ? ` ${word}` : word;
      }
    }
    if (line) rows.push(line);
    return rows;
  }
  do {
    ctx.font = font(px);
    lines = wrap(String(name).trim());
    if ((lines.length <= 3 && lines.length * (px + 3) + (printBus ? 25 : 0) <= 117) || px <= 11) break;
    px -= 2;
  } while (true);
  ctx.textBaseline = "top";
  const step = px + 3;
  const blockHeight = lines.length * step + (printBus ? 25 : 0);
  const textTop = Math.max(5, Math.floor((canvas.height - blockHeight) / 2));
  lines.forEach((line, index) => ctx.fillText(line, textX, textTop + index * step));
  if (printBus) {
    ctx.font = "600 21px Arial, sans-serif";
    ctx.fillText(busName, textX, textTop + lines.length * step + 3, textWidth);
  }
  return canvas;
}
