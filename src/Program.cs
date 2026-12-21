using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.PixelFormats;
using SixLabors.ImageSharp.Formats.Gif;
using Color = System.Drawing.Color;
using Image = SixLabors.ImageSharp.Image;
using Rgba32 = SixLabors.ImageSharp.PixelFormats.Rgba32;
using PointF = System.Drawing.PointF;
using Rectangle = System.Drawing.Rectangle;
using RectangleF = System.Drawing.RectangleF;
using Size = System.Drawing.Size;
using Point = System.Drawing.Point;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Threading;

class Req {
    public int id { get; set; }
    public string design { get; set; }
    public string state { get; set; }
    public string project { get; set; }
    public string status { get; set; }
    public string detail { get; set; }
    public string model { get; set; }
    public int frames { get; set; }
    public int delay { get; set; }
}

class Theme {
    public Color BgTop, BgBot, Accent, Bright, TextSub;
}

static class Palette {
    public static Theme ForState(string state) {
        switch (state) {
            case "working":
                return new Theme {
                    BgTop = Color.FromArgb(12, 74, 110), BgBot = Color.FromArgb(8, 47, 73),
                    Accent = Color.FromArgb(2, 132, 199), Bright = Color.FromArgb(56, 189, 248),
                    TextSub = Color.FromArgb(186, 230, 253)
                };
            case "attention":
                return new Theme {
                    BgTop = Color.FromArgb(120, 53, 15), BgBot = Color.FromArgb(45, 26, 3),
                    Accent = Color.FromArgb(245, 158, 11), Bright = Color.FromArgb(251, 191, 36),
                    TextSub = Color.FromArgb(253, 230, 138)
                };
            case "error":
                return new Theme {
                    BgTop = Color.FromArgb(127, 29, 29), BgBot = Color.FromArgb(69, 10, 10),
                    Accent = Color.FromArgb(239, 68, 68), Bright = Color.FromArgb(248, 113, 113),
                    TextSub = Color.FromArgb(254, 202, 202)
                };
            case "paused":
                return new Theme {
                    BgTop = Color.FromArgb(31, 41, 55), BgBot = Color.FromArgb(11, 18, 32),
                    Accent = Color.FromArgb(107, 114, 128), Bright = Color.FromArgb(156, 163, 175),
                    TextSub = Color.FromArgb(209, 213, 219)
                };
            case "offline":
                return new Theme {
                    BgTop = Color.FromArgb(51, 65, 85), BgBot = Color.FromArgb(15, 23, 42),
                    Accent = Color.FromArgb(100, 116, 139), Bright = Color.FromArgb(148, 163, 184),
                    TextSub = Color.FromArgb(226, 232, 240)
                };
            default: // idle
                return new Theme {
                    BgTop = Color.FromArgb(6, 78, 59), BgBot = Color.FromArgb(2, 24, 22),
                    Accent = Color.FromArgb(34, 197, 94), Bright = Color.FromArgb(74, 222, 128),
                    TextSub = Color.FromArgb(187, 247, 208)
                };
        }
    }
}

class Program {
    const int SIZE = 144;

    static void Main(string[] args) {
        bool once = false;
        string inputFile = null;
        for (int i = 0; i < args.Length; i++) {
            if (args[i] == "--once") once = true;
            else if (args[i] == "--in" && i + 1 < args.Length) inputFile = args[++i];
        }

        if (inputFile != null) {
            Render(File.ReadAllLines(inputFile));
            return;
        }
        if (once) {
            // demo: несколько состояний в файлы
            var demos = new[] { "working", "idle", "attention", "paused", "error", "offline" };
            foreach (var st in demos) {
                byte[] gif = RenderOne(new Req {
                    id = 1, design = "neon", state = st, project = "MiraBox",
                    status = st == "working" ? "WORK" : (st == "idle" ? "IDLE" : "ASK"),
                    detail = "edit · 2m 14s", model = "DS 4.1", frames = st == "working" ? 8 : 1, delay = 8
                });
                File.WriteAllBytes("demo-" + st + ".gif", gif);
                Console.Error.WriteLine("demo-" + st + ".gif " + gif.Length + " bytes");
            }
            return;
        }

        string line;
        while ((line = Console.In.ReadLine()) != null) {
            line = line.Trim();
            if (line.Length == 0) continue;
            try {
                var req = JsonSerializer.Deserialize<Req>(line);
                byte[] gif = RenderOne(req);
                Console.WriteLine(JsonSerializer.Serialize(new { id = req.id, gif = Convert.ToBase64String(gif) }));
                Console.Out.Flush();
            } catch (Exception ex) {
                Console.WriteLine(JsonSerializer.Serialize(new { id = 0, error = ex.Message }));
                Console.Out.Flush();
            }
        }
    }

    static void Render(string[] lines) {
        foreach (var line in lines) {
            if (line.Trim().Length == 0) continue;
            var req = JsonSerializer.Deserialize<Req>(line);
            byte[] gif = RenderOne(req);
            File.WriteAllBytes("out-" + req.id + ".gif", gif);
            Console.Error.WriteLine("out-" + req.id + ".gif " + gif.Length);
        }
    }

    static byte[] RenderOne(Req req) {
        var theme = Palette.ForState(req.state ?? "idle");
        int frames = req.frames <= 0 ? 1 : Math.Min(req.frames, 24);
        int delay = req.delay <= 0 ? 8 : req.delay; // 1/100 s
        var bitmaps = new List<Bitmap>();
        for (int i = 0; i < frames; i++) {
            double phase = frames <= 1 ? 0 : (double)i / frames;
            bitmaps.Add(DrawFrame(req, theme, phase));
        }
        var gif = EncodeGif(bitmaps, delay);
        foreach (var b in bitmaps) b.Dispose();
        return gif;
    }

    /* ==================== DRAWING ==================== */

    static Bitmap DrawFrame(Req r, Theme t, double p) {
        var bmp = new Bitmap(SIZE, SIZE, PixelFormat.Format32bppArgb);
        using var g = Graphics.FromImage(bmp);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;

        string design = string.IsNullOrEmpty(r.design) ? "neon" : r.design;
        switch (design) {
            case "terminal": DrawTerminal(g, r, t, p); break;
            case "radar": DrawRadar(g, r, t, p); break;
            case "minimal": DrawMinimal(g, r, t, p); break;
            case "split": DrawSplit(g, r, t, p); break;
            case "cyberpunk": DrawCyber(g, r, t, p); break;
            default: DrawNeon(g, r, t, p); break;
        }
        return bmp;
    }

    static void FillGradient(Graphics g, Color top, Color bot) {
        using var br = new LinearGradientBrush(new Rectangle(0, 0, SIZE, SIZE), top, bot, 90f);
        g.FillRectangle(br, 0, 0, SIZE, SIZE);
    }

    static void RoundedRect(Graphics g, float x, float y, float w, float h, float rad, Color fill, Color? stroke, float sw) {
        using var path = RoundPath(x, y, w, h, rad);
        if (fill.A > 0) using (var br = new SolidBrush(fill)) g.FillPath(br, path);
        if (stroke.HasValue) using (var pen = new Pen(stroke.Value, sw)) g.DrawPath(pen, path);
    }

    static GraphicsPath RoundPath(float x, float y, float w, float h, float r) {
        var path = new GraphicsPath();
        float d = r * 2;
        path.AddArc(x, y, d, d, 180, 90);
        path.AddArc(x + w - d, y, d, d, 270, 90);
        path.AddArc(x + w - d, y + h - d, d, d, 0, 90);
        path.AddArc(x, y + h - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    static void DrawText(Graphics g, string text, Font font, Color color, float x, float y, float w, float h, StringAlignment align = StringAlignment.Center) {
        using var br = new SolidBrush(color);
        using var sf = new StringFormat { Alignment = align, LineAlignment = StringAlignment.Center, Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap };
        g.DrawString(text ?? "", font, br, new RectangleF(x, y, w, h), sf);
    }

    static Font FitFont(Graphics g, string text, string family, float maxSize, float width, FontStyle style = FontStyle.Bold, float minSize = 12) {
        float size = maxSize;
        while (size > minSize) {
            var f = new Font(family, size, style, GraphicsUnit.Pixel);
            var sz = g.MeasureString(text ?? "", f);
            if (sz.Width <= width) return f;
            f.Dispose();
            size -= 2;
        }
        return new Font(family, minSize, style, GraphicsUnit.Pixel);
    }

    // 1. NEON: градиент + пульсирующая рамка + движущаяся точка
    static void DrawNeon(Graphics g, Req r, Theme t, double p) {
        FillGradient(g, t.BgTop, t.BgBot);
        double pulse = 0.55 + 0.45 * Math.Sin(p * Math.PI * 2);
        using (var pen = new Pen(Color.FromArgb((int)(120 + 120 * pulse), t.Bright), 4f))
            g.DrawPath(pen, RoundPath(3, 3, SIZE - 6, SIZE - 6, 18));
        RoundedRect(g, 10, 10, 124, 24, 8, Color.FromArgb(140, 0, 0, 0), null, 0);

        using (var f = new Font("Segoe UI", 14, FontStyle.Bold, GraphicsUnit.Pixel))
            DrawText(g, r.project ?? "", f, Color.White, 14, 12, 78, 20, StringAlignment.Near);
        using (var f = new Font("Segoe UI", 11, FontStyle.Bold, GraphicsUnit.Pixel))
            DrawText(g, r.model ?? "", f, t.Bright, 92, 12, 42, 20, StringAlignment.Far);

        using (var f = FitFont(g, r.status ?? "", "Segoe UI", 46, 124))
            DrawText(g, r.status ?? "", f, Color.White, 10, 42, 124, 52);

        using (var f = new Font("Segoe UI", 12, FontStyle.Bold, GraphicsUnit.Pixel))
            DrawText(g, r.detail ?? "", f, t.TextSub, 10, 96, 124, 16);

        // прогресс-полоса + бегущая точка
        RoundedRect(g, 14, 118, 116, 8, 4, Color.FromArgb(120, 0, 0, 0), null, 0);
        float x = 14 + (float)(p * 96);
        RoundedRect(g, x, 118, 20, 8, 4, t.Bright, null, 0);
    }

    // 2. TERMINAL: консоль, мигающий курсор
    static void DrawTerminal(Graphics g, Req r, Theme t, double p) {
        g.Clear(Color.FromArgb(5, 8, 5));
        using (var pen = new Pen(t.Bright, 3f)) g.DrawPath(pen, RoundPath(3, 3, SIZE - 6, SIZE - 6, 14));
        RoundedRect(g, 7, 7, 130, 22, 7, Color.FromArgb(17, 28, 20), null, 0);
        using (var f = new Font("Consolas", 12, FontStyle.Bold, GraphicsUnit.Pixel))
            DrawText(g, "> " + (r.project ?? ""), f, t.Bright, 14, 8, 116, 20, StringAlignment.Near);

        using (var f = FitFont(g, r.status ?? "", "Consolas", 40, 124))
            DrawText(g, r.status ?? "", f, t.Bright, 10, 44, 124, 46);

        using (var f = new Font("Consolas", 12, FontStyle.Regular, GraphicsUnit.Pixel))
            DrawText(g, r.detail ?? "", f, Color.White, 10, 94, 124, 16);

        bool cursorOn = p < 0.5;
        if (cursorOn) RoundedRect(g, 14, 118, 12, 12, 2, t.Bright, null, 0);
        using (var f = new Font("Consolas", 11, FontStyle.Bold, GraphicsUnit.Pixel))
            DrawText(g, r.model ?? "", f, t.TextSub, 34, 116, 96, 16, StringAlignment.Near);
    }

    // 3. RADAR: вращающийся сектор + кольца
    static void DrawRadar(Graphics g, Req r, Theme t, double p) {
        g.Clear(Color.FromArgb(8, 12, 20));
        using (var pen = new Pen(t.Accent, 3f)) g.DrawPath(pen, RoundPath(3, 3, SIZE - 6, SIZE - 6, 18));

        float cx = 72, cy = 66;
        using (var pen = new Pen(Color.FromArgb(70, t.Bright), 6f)) {
            g.DrawEllipse(pen, cx - 52, cy - 52, 104, 104);
            g.DrawEllipse(pen, cx - 34, cy - 34, 68, 68);
        }
        float ang = (float)(p * 360);
        using (var pen = new Pen(t.Bright, 5f)) {
            pen.StartCap = LineCap.Round; pen.EndCap = LineCap.Round;
            for (int i = 0; i < 3; i++) {
                float a0 = ang - i * 12;
                double rad = a0 * Math.PI / 180;
                g.DrawArc(pen, cx - 52, cy - 52, 104, 104, a0, 10);
            }
        }
        using (var f = FitFont(g, r.status ?? "", "Segoe UI", 26, 86))
            DrawText(g, r.status ?? "", f, Color.White, 28, 54, 88, 30);

        using (var f = new Font("Segoe UI", 13, FontStyle.Bold, GraphicsUnit.Pixel))
            DrawText(g, r.project ?? "", f, t.TextSub, 10, 112, 124, 18);
    }

    // 4. MINIMAL: чёрный, огромный статус, пульсирующее подчёркивание
    static void DrawMinimal(Graphics g, Req r, Theme t, double p) {
        g.Clear(Color.Black);
        using (var f = new Font("Segoe UI", 12, FontStyle.Bold, GraphicsUnit.Pixel))
            DrawText(g, r.project ?? "", f, Color.FromArgb(160, 160, 170), 12, 12, 120, 16, StringAlignment.Near);

        using (var f = FitFont(g, r.status ?? "", "Segoe UI", 56, 132))
            DrawText(g, r.status ?? "", f, Color.White, 6, 44, 132, 60);

        float w = 40 + (float)(70 * Math.Abs(Math.Sin(p * Math.PI)));
        RoundedRect(g, 72 - w / 2, 112, w, 6, 3, t.Bright, null, 0);

        using (var f = new Font("Segoe UI", 11, FontStyle.Bold, GraphicsUnit.Pixel))
            DrawText(g, r.detail ?? "", f, t.TextSub, 8, 122, 128, 14);
    }

    // 5. SPLIT: яркая шапка + крупный статус
    static void DrawSplit(Graphics g, Req r, Theme t, double p) {
        g.Clear(Color.FromArgb(11, 15, 23));
        RoundedRect(g, 4, 4, 136, 40, 14, t.Bright, null, 0);
        using (var f = FitFont(g, r.project ?? "", "Segoe UI", 17, 118, FontStyle.Bold, 11))
            DrawText(g, r.project ?? "", f, Color.FromArgb(5, 27, 17), 14, 10, 116, 28, StringAlignment.Near);
        using (var pen = new Pen(t.Bright, 3f)) g.DrawPath(pen, RoundPath(3, 3, SIZE - 6, SIZE - 6, 18));

        using (var f = FitFont(g, r.status ?? "", "Segoe UI", 50, 128))
            DrawText(g, r.status ?? "", f, Color.White, 8, 52, 128, 54);

        using (var f = new Font("Segoe UI", 12, FontStyle.Bold, GraphicsUnit.Pixel))
            DrawText(g, r.detail ?? "", f, t.TextSub, 10, 108, 124, 16);

        float w = 30 + (float)(80 * (0.5 + 0.5 * Math.Sin(p * Math.PI * 2)));
        RoundedRect(g, 16, 126, w, 5, 2, t.Accent, null, 0);
    }

    // 6. CYBERPUNK: скошенный HUD + сканирующая линия
    static void DrawCyber(Graphics g, Req r, Theme t, double p) {
        g.Clear(Color.FromArgb(7, 7, 12));
        var poly = new[] {
            new PointF(10, 5), new PointF(124, 5), new PointF(139, 20),
            new PointF(139, 139), new PointF(20, 139), new PointF(5, 124), new PointF(5, 10)
        };
        using (var br = new SolidBrush(Color.FromArgb(14, 16, 26))) g.FillPolygon(br, poly);
        using (var pen = new Pen(t.Bright, 3f)) g.DrawPolygon(pen, poly);

        using (var f = new Font("Consolas", 13, FontStyle.Bold, GraphicsUnit.Pixel))
            DrawText(g, "//" + (r.project ?? ""), f, t.Bright, 16, 10, 112, 20, StringAlignment.Near);

        using (var pen = new Pen(Color.FromArgb(90, t.Bright), 2f)) g.DrawLine(pen, 12, 34, 132, 34);

        using (var f = FitFont(g, r.status ?? "", "Consolas", 40, 120))
            DrawText(g, r.status ?? "", f, Color.White, 12, 46, 120, 46);

        using (var f = new Font("Consolas", 11, FontStyle.Bold, GraphicsUnit.Pixel))
            DrawText(g, r.detail ?? "", f, t.TextSub, 12, 94, 120, 16);

        float y = 40 + (float)(p * 90);
        using (var pen = new Pen(Color.FromArgb(120, t.Bright), 2f)) g.DrawLine(pen, 14, y, 130, y);
        using (var f = new Font("Consolas", 11, FontStyle.Bold, GraphicsUnit.Pixel))
            DrawText(g, r.model ?? "", f, t.Bright, 12, 116, 120, 16, StringAlignment.Near);
    }

    
    /* ==================== GIF (ImageSharp) ==================== */

    static Image<Rgba32> ToImageSharp(Bitmap bmp) {
        int w = bmp.Width, h = bmp.Height;
        var data = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        int stride = data.Stride;
        var buf = new byte[stride * h];
        System.Runtime.InteropServices.Marshal.Copy(data.Scan0, buf, 0, buf.Length);
        bmp.UnlockBits(data);

        var px = new byte[w * h * 4];
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                int o = y * stride + x * 4;
                int d = (y * w + x) * 4;
                px[d + 0] = buf[o + 2]; // R
                px[d + 1] = buf[o + 1]; // G
                px[d + 2] = buf[o + 0]; // B
                px[d + 3] = buf[o + 3]; // A
            }
        }
        return Image.LoadPixelData<Rgba32>(px, w, h);
    }

    static byte[] EncodeGif(List<Bitmap> frames, int delayCs) {
        var images = new List<Image<Rgba32>>();
        foreach (var b in frames) images.Add(ToImageSharp(b));

        var root = images[0];
        for (int i = 1; i < images.Count; i++) {
            images[i].Frames.RootFrame.Metadata.GetGifMetadata().FrameDelay = Math.Max(2, delayCs);
            root.Frames.AddFrame(images[i].Frames.RootFrame);
            images[i].Dispose();
        }
        root.Frames.RootFrame.Metadata.GetGifMetadata().FrameDelay = Math.Max(2, delayCs);
        root.Metadata.GetGifMetadata().RepeatCount = 0;

        using var ms = new MemoryStream();
        root.SaveAsGif(ms);
        root.Dispose();
        return ms.ToArray();
    }
}