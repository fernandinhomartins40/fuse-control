// Janelas e programas do computador, para usar pelo celular sem mirar com o mouse: lista, imagem de uma janela só,
// botões e campos dela (os que o Windows informa para leitores de tela), toque, texto e teclas.
// Um PowerShell fica ligado enquanto a tela está em uso e fala por linhas de JSON; o C# abaixo é compilado nele (C# 5).
const { spawn, execFile } = require('child_process');
const crypto = require('crypto');
const os = require('os');
const path = require('path');

const CODIGO = String.raw`
using System; using System.Collections.Generic; using System.Diagnostics; using System.Drawing; using System.Drawing.Imaging; using System.IO; using System.Linq;
using System.Runtime.InteropServices; using System.Text; using System.Threading; using System.Threading.Tasks; using System.Web.Script.Serialization; using System.Windows.Automation;
public static class FuseJanelas {
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct UNIAO { [FieldOffset(0)] public MOUSEINPUT m; [FieldOffset(0)] public KEYBDINPUT k; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint tipo; public UNIAO u; }
  delegate bool Cada(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Cada c, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] i, int t);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [StructLayout(LayoutKind.Sequential)] struct LUGAR { public int tam, flags, mostra; public Point min, max; public RECT normal; }
  [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr h, ref LUGAR l);
  [DllImport("user32.dll")] static extern bool SetWindowPlacement(IntPtr h, ref LUGAR l);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr d, int x, int y, int w, int a, uint f);
  [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int t);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT v, int t);

  // No celular a janela fica em pé, com a proporção da tela dele; o lugar de antes fica guardado para voltar.
  static readonly Dictionary<IntPtr, LUGAR> antes = new Dictionary<IntPtr, LUGAR>();
  static void Caber(IntPtr h, double w, double a) {
    if (!antes.ContainsKey(h)) { var l = new LUGAR(); l.tam = Marshal.SizeOf(typeof(LUGAR)); GetWindowPlacement(h, ref l); antes[h] = l; }
    Focar(h); if (IsZoomed(h)) { ShowWindow(h, 9); Thread.Sleep(200); }
    var t = System.Windows.Forms.Screen.FromHandle(h).WorkingArea; double k = GetDpiForWindow(h) / 96.0;
    int lw = (int)(Math.Max(500, Math.Min(w, 1400)) * k), lh = (int)(lw * a / w); if (lh > t.Height) { lh = t.Height; if (w > a) lw = Math.Min(t.Width, (int)(lh * w / a)); } lw = Math.Min(lw, t.Width);
    SetWindowPos(h, IntPtr.Zero, t.X + (t.Width - lw) / 2, t.Y + (t.Height - lh) / 2, lw, lh, 0x14); Thread.Sleep(250);
  }
  static void Soltar(IntPtr h) { LUGAR l; if (!antes.TryGetValue(h, out l)) return; antes.Remove(h); if (IsWindow(h)) SetWindowPlacement(h, ref l); }
  static bool NumCampo() { bool sim = false; try { Task.Run(delegate { try { var e = AutomationElement.FocusedElement; object v; var t = e.Current.ControlType; sim = t == ControlType.Edit || ((t == ControlType.Document || t == ControlType.ComboBox) && e.TryGetCurrentPattern(ValuePattern.Pattern, out v) && !((ValuePattern)v).Current.IsReadOnly); } catch { } }).Wait(500); } catch { } return sim; }
  static readonly Dictionary<string, string> icones = new Dictionary<string, string>();
  static string Icone(string exe) { string s; if (icones.TryGetValue(exe, out s)) return s; s = ""; try { using (var i = Icon.ExtractAssociatedIcon(exe)) using (var b = i.ToBitmap()) using (var m = new MemoryStream()) { b.Save(m, ImageFormat.Png); s = Convert.ToBase64String(m.ToArray()); } } catch { } icones[exe] = s; return s; }

  class Peca { public AutomationElement e; public string tipo, nome; public Rectangle r; }
  static List<Peca> pecas = new List<Peca>(); static long pecasDe = 0;
  static string Titulo(IntPtr h) { var s = new StringBuilder(400); GetWindowText(h, s, 400); return s.ToString(); }
  static string Classe(IntPtr h) { var s = new StringBuilder(200); GetClassName(h, s, 200); return s.ToString(); }
  static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  static Rectangle Area(IntPtr h) { RECT r; if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) GetWindowRect(h, out r); return Rectangle.FromLTRB(r.L, r.T, r.R, r.B); }
  static bool DeVerdade(IntPtr h) {
    if (!IsWindowVisible(h) || Titulo(h) == "") return false;
    int ex = GetWindowLong(h, -20), oculta; if ((ex & 0x80) != 0) return false;
    if (GetWindow(h, 4) != IntPtr.Zero && (ex & 0x40000) == 0) return false;
    if (DwmGetWindowAttribute(h, 14, out oculta, 4) == 0 && oculta != 0) return false;
    string c = Classe(h); return c != "Progman" && c != "WorkerW";
  }
  static IntPtr Achar(Dictionary<string, object> q) { var h = new IntPtr(Convert.ToInt64(q["id"])); if (!IsWindow(h) || !DeVerdade(h)) throw new Exception("Esta janela já fechou."); return h; }
  static object Lista() {
    var l = new List<object>(); var nomes = new Dictionary<uint, object[]>(); IntPtr frente = GetForegroundWindow();
    EnumWindows(delegate(IntPtr h, IntPtr p) {
      if (!DeVerdade(h)) return true;
      uint pid = Pid(h);
      if (!nomes.ContainsKey(pid)) { string n = "", exe = "", ico = ""; try { var pr = Process.GetProcessById((int)pid); exe = pr.ProcessName; n = pr.MainModule.FileVersionInfo.FileDescription; ico = Icone(pr.MainModule.FileName); } catch { } nomes[pid] = new object[] { String.IsNullOrWhiteSpace(n) ? exe : n.Trim(), exe, ico }; }
      l.Add(new { id = h.ToInt64().ToString(), titulo = Titulo(h), programa = nomes[pid][0], exe = nomes[pid][1], icone = nomes[pid][2], pid = pid, minimizada = IsIconic(h), frente = h == frente });
      return true;
    }, IntPtr.Zero);
    return l;
  }
  static INPUT Tecla(ushort vk, ushort scan, uint f) { var i = new INPUT(); i.tipo = 1; i.u.k.vk = vk; i.u.k.scan = scan; i.u.k.flags = f; return i; }
  static INPUT Rato(uint f, int d) { var i = new INPUT(); i.tipo = 0; i.u.m.flags = f; i.u.m.data = unchecked((uint)d); return i; }
  static void Mandar(params INPUT[] i) { if (SendInput((uint)i.Length, i, Marshal.SizeOf(typeof(INPUT))) == 0) throw new Exception("O Windows não aceitou o comando. A tela pode estar bloqueada."); }
  static void Focar(IntPtr h) {
    if (IsIconic(h)) { ShowWindow(h, 9); Thread.Sleep(250); }
    if (GetForegroundWindow() != IntPtr.Zero && Pid(GetForegroundWindow()) == Pid(h) && DoGrupo(GetForegroundWindow(), h)) return; // já na frente, ou com um menu dela aberto
    for (int i = 0; i < 3 && GetForegroundWindow() != h; i++) { SendInput(2, new INPUT[] { Tecla(0x12, 0, 0), Tecla(0x12, 0, 2) }, Marshal.SizeOf(typeof(INPUT))); SetForegroundWindow(h); Thread.Sleep(150); }
    if (GetForegroundWindow() != h) throw new Exception("O Windows não trouxe esta janela para a frente. Tente de novo.");
  }
  // A própria janela, um aviso ou diálogo dela, ou um menu aberto.
  static bool DoGrupo(IntPtr x, IntPtr h) { if (x == h || Classe(x) == "#32768") return true; for (int i = 0; i < 5 && x != IntPtr.Zero; i++) { x = GetWindow(x, 4); if (x == h) return true; } return false; }
  static object Ver(IntPtr h, int larg) {
    if (IsIconic(h)) throw new Exception("Esta janela está minimizada.");
    Rectangle r = Area(h); if (r.Width < 2 || r.Height < 2) throw new Exception("Esta janela não tem nada para mostrar.");
    using (var b = new Bitmap(r.Width, r.Height, PixelFormat.Format24bppRgb)) {
      using (var g = Graphics.FromImage(b)) {
        if (DoGrupo(GetForegroundWindow(), h)) { try { g.CopyFromScreen(r.Location, Point.Empty, r.Size); } catch { throw new Exception("Não dá para ver a tela agora: o computador pode estar bloqueado."); } }
        else { RECT w; GetWindowRect(h, out w); using (var t = new Bitmap(Math.Max(1, w.R - w.L), Math.Max(1, w.B - w.T))) { using (var gt = Graphics.FromImage(t)) { IntPtr dc = gt.GetHdc(); PrintWindow(h, dc, 2); gt.ReleaseHdc(dc); } g.DrawImage(t, w.L - r.X, w.T - r.Y, t.Width, t.Height); } }
      }
      double k = Math.Min(1.0, (double)larg / r.Width); int nw = Math.Max(1, (int)(r.Width * k)), nh = Math.Max(1, (int)(r.Height * k));
      using (var s = new Bitmap(nw, nh, PixelFormat.Format24bppRgb)) using (var m = new MemoryStream()) {
        using (var g = Graphics.FromImage(s)) { g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic; g.DrawImage(b, 0, 0, nw, nh); }
        var ps = new EncoderParameters(1); ps.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 68L);
        s.Save(m, ImageCodecInfo.GetImageEncoders().First(c => c.MimeType == "image/jpeg"), ps);
        return new { imagem = Convert.ToBase64String(m.ToArray()), w = nw, h = nh, titulo = Titulo(h) };
      }
    }
  }
  static readonly Dictionary<ControlType, string> TIPOS = new Dictionary<ControlType, string> { { ControlType.Button, "botao" }, { ControlType.SplitButton, "botao" }, { ControlType.MenuItem, "menu" }, { ControlType.Hyperlink, "link" }, { ControlType.TabItem, "aba" }, { ControlType.ListItem, "item" }, { ControlType.TreeItem, "item" }, { ControlType.DataItem, "item" }, { ControlType.CheckBox, "marcar" }, { ControlType.RadioButton, "marcar" }, { ControlType.ComboBox, "escolha" }, { ControlType.Edit, "campo" } };
  static object Controles(IntPtr h) {
    Rectangle area = Area(h); var achadas = new List<Peca>(); var raizes = new List<IntPtr> { h };
    EnumWindows(delegate(IntPtr x, IntPtr p) { if (x != h && IsWindowVisible(x) && Pid(x) == Pid(h) && DoGrupo(x, h)) raizes.Insert(0, x); return true; }, IntPtr.Zero);
    var tarefa = Task.Run(delegate {
      SetThreadDpiAwarenessContext(new IntPtr(-4));
      var cr = new CacheRequest(); cr.Add(AutomationElement.NameProperty); cr.Add(AutomationElement.ControlTypeProperty); cr.Add(AutomationElement.BoundingRectangleProperty); cr.Add(AutomationElement.HelpTextProperty);
      var cond = new AndCondition(new PropertyCondition(AutomationElement.IsOffscreenProperty, false), new PropertyCondition(AutomationElement.IsEnabledProperty, true), new OrCondition(TIPOS.Keys.Select(t => (Condition)new PropertyCondition(AutomationElement.ControlTypeProperty, t)).ToArray()));
      foreach (var raiz in raizes) { try { using (cr.Activate()) foreach (AutomationElement e in AutomationElement.FromHandle(raiz).FindAll(TreeScope.Descendants, cond)) {
        var c = e.Cached; var b = c.BoundingRectangle; if (b.IsEmpty || b.Width < 4 || b.Height < 4) continue;
        string tipo = TIPOS[c.ControlType], nome = String.IsNullOrWhiteSpace(c.Name) ? c.HelpText : c.Name; if (String.IsNullOrWhiteSpace(nome)) { if (tipo != "campo") continue; nome = "Campo de texto"; }
        var r = Rectangle.FromLTRB((int)b.Left, (int)b.Top, (int)b.Right, (int)b.Bottom); if (raiz == h && !r.IntersectsWith(area)) continue;
        lock (achadas) { if (achadas.Count >= 400) return; if (!achadas.Any(a => a.nome == nome && a.r == r)) achadas.Add(new Peca { e = e, tipo = tipo, nome = nome.Length > 160 ? nome.Substring(0, 160) : nome, r = r }); }
      } } catch (ElementNotAvailableException) { } }
    });
    try { tarefa.Wait(9000); } catch { }
    lock (achadas) { pecas = achadas.ToList(); } pecasDe = h.ToInt64();
    return new { completo = tarefa.IsCompleted, itens = pecas.Select((p, i) => new { i = i, tipo = p.tipo, nome = p.nome }).ToList() };
  }
  static void Clicar(int x, int y, string como) {
    SetCursorPos(x, y); Thread.Sleep(60); uint d = como == "direito" ? 8u : 2u, u = como == "direito" ? 16u : 4u;
    for (int i = 0; i < (como == "duplo" ? 2 : 1); i++) { Mandar(Rato(d, 0)); Thread.Sleep(35); Mandar(Rato(u, 0)); Thread.Sleep(50); }
  }
  static void Usar(IntPtr h, int i, string nome, string como) {
    if (pecasDe != h.ToInt64() || i < 0 || i >= pecas.Count || pecas[i].nome != nome) throw new Exception("A janela mudou. Atualize a lista.");
    var p = pecas[i]; Focar(h);
    if (como == "" && (p.tipo == "botao" || p.tipo == "link" || p.tipo == "menu" || p.tipo == "aba" || p.tipo == "marcar")) {
      bool foi = false; Exception erro = null;
      var t = Task.Run(delegate { try { object x;
        if (p.e.TryGetCurrentPattern(InvokePattern.Pattern, out x)) { foi = true; ((InvokePattern)x).Invoke(); }
        else if (p.e.TryGetCurrentPattern(TogglePattern.Pattern, out x)) { foi = true; ((TogglePattern)x).Toggle(); }
        else if (p.e.TryGetCurrentPattern(SelectionItemPattern.Pattern, out x)) { foi = true; ((SelectionItemPattern)x).Select(); }
        else if (p.e.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out x)) { foi = true; var ec = (ExpandCollapsePattern)x; if (ec.Current.ExpandCollapseState == ExpandCollapseState.Expanded) ec.Collapse(); else ec.Expand(); }
      } catch (Exception e) { erro = e; foi = false; } });
      bool acabou = t.Wait(3000); // um botão que abre um aviso só responde quando o aviso fecha
      if (foi || !acabou) return;
      if (erro is ElementNotAvailableException) throw new Exception("A janela mudou. Atualize a lista.");
    }
    System.Windows.Rect b; try { b = p.e.Current.BoundingRectangle; } catch (ElementNotAvailableException) { throw new Exception("A janela mudou. Atualize a lista."); }
    if (b.IsEmpty) throw new Exception("Isso não está mais na tela. Atualize a lista.");
    Clicar((int)(b.Left + b.Width / 2), (int)(b.Top + b.Height / 2), como);
  }
  // O dedo é largo: se caiu perto de um botão, mas fora de todos, vale o mais perto.
  static object Tocar(IntPtr h, double fx, double fy, string como) {
    Focar(h); Rectangle a = Area(h); int x = a.X + (int)(fx * (a.Width - 1)), y = a.Y + (int)(fy * (a.Height - 1)); string perto = "";
    if (pecasDe == h.ToInt64() && !pecas.Any(p => p.r.Contains(x, y))) {
      double raio = Math.Max(14, a.Width * 0.022); Peca m = null; double md = raio;
      foreach (var p in pecas) { double dx = Math.Max(0, Math.Max(p.r.Left - x, x - p.r.Right)), dy = Math.Max(0, Math.Max(p.r.Top - y, y - p.r.Bottom)), d = Math.Sqrt(dx * dx + dy * dy); if (d < md) { md = d; m = p; } }
      if (m != null) { try { var b = m.e.Current.BoundingRectangle; if ((int)b.Left == m.r.Left && (int)b.Top == m.r.Top) { x = (int)Math.Min(Math.Max(x, b.Left + b.Width / 4), b.Right - b.Width / 4); y = (int)(b.Top + b.Height / 2); perto = m.nome; } } catch { } }
    }
    Clicar(x, y, como); Thread.Sleep(80); return new { perto = perto, campo = como == "" && NumCampo() };
  }
  static readonly Dictionary<string, ushort> VK = new Dictionary<string, ushort> { { "enter", 13 }, { "esc", 27 }, { "tab", 9 }, { "backspace", 8 }, { "delete", 46 }, { "up", 38 }, { "down", 40 }, { "left", 37 }, { "right", 39 }, { "home", 36 }, { "end", 35 }, { "page_up", 33 }, { "page_down", 34 }, { "ctrl", 17 }, { "shift", 16 }, { "alt", 18 }, { "f5", 116 } };
  static void Teclas(string k) { var vs = k.Split('+').Select(x => VK.ContainsKey(x) ? VK[x] : (ushort)Char.ToUpperInvariant(x[0])).ToArray(); foreach (var v in vs) { Mandar(Tecla(v, 0, v >= 33 && v <= 46 ? 1u : 0u)); Thread.Sleep(15); } foreach (var v in vs.Reverse()) Mandar(Tecla(v, 0, (v >= 33 && v <= 46 ? 1u : 0u) | 2u)); }
  static void Escrever(string s) { foreach (char c in s.Replace("\r", "")) { if (c == '\n') { Mandar(Tecla(13, 0, 0), Tecla(13, 0, 2)); } else Mandar(Tecla(0, c, 4), Tecla(0, c, 6)); Thread.Sleep(3); } }
  static string S(Dictionary<string, object> q, string k) { return q.ContainsKey(k) && q[k] != null ? q[k].ToString() : ""; }
  static double N(Dictionary<string, object> q, string k) { return Convert.ToDouble(q[k], System.Globalization.CultureInfo.InvariantCulture); }
  static object Fazer(Dictionary<string, object> q) {
    string f = S(q, "f"); if (f == "lista") return Lista();
    IntPtr h = Achar(q); object ok = new { ok = true };
    switch (f) {
      case "ver": return Ver(h, (int)N(q, "larg"));
      case "controles": return Controles(h);
      case "focar": Focar(h); return ok;
      case "caber": Caber(h, N(q, "w"), N(q, "h")); return ok;
      case "soltar": Soltar(h); return ok;
      case "minimizar": ShowWindow(h, 6); return ok;
      case "maximizar": Focar(h); ShowWindow(h, IsZoomed(h) ? 9 : 3); return ok;
      case "fechar": if (IsIconic(h)) ShowWindow(h, 9); PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero); for (int i = 0; i < 12 && IsWindow(h) && IsWindowVisible(h); i++) Thread.Sleep(200); return new { fechou = !IsWindow(h) || !IsWindowVisible(h) };
      case "usar": Usar(h, (int)N(q, "i"), S(q, "nome"), S(q, "como")); return ok;
      case "tocar": return Tocar(h, N(q, "x"), N(q, "y"), S(q, "como"));
      case "texto": Focar(h); Escrever(S(q, "s")); return ok;
      case "tecla": Focar(h); Teclas(S(q, "k")); return ok;
      case "rolar": { Focar(h); var a = Area(h); SetCursorPos(a.X + (int)(N(q, "x") * a.Width), a.Y + (int)(N(q, "y") * a.Height)); Thread.Sleep(30); Mandar(Rato(0x800, (int)N(q, "dy") * 120)); return ok; }
    }
    throw new Exception("Pedido desconhecido.");
  }
  public static void Rodar() {
    SetThreadDpiAwarenessContext(new IntPtr(-4)); var js = new JavaScriptSerializer(); js.MaxJsonLength = 60000000;
    var saida = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)); saida.AutoFlush = true; saida.WriteLine("{\"n\":0,\"ok\":true}"); string l;
    while ((l = Console.In.ReadLine()) != null) { if (l == "") continue; object n = null; try { var q = js.Deserialize<Dictionary<string, object>>(l); n = q["n"]; saida.WriteLine(js.Serialize(new { n = n, ok = true, dados = Fazer(q) })); } catch (Exception e) { saida.WriteLine(js.Serialize(new { n = n, ok = false, erro = e.Message })); } }
    foreach (var h in antes.Keys.ToList()) Soltar(h);
  }
}`;
const LIGAR = "$ErrorActionPreference='Stop';Add-Type -TypeDefinition ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadLine()))) -ReferencedAssemblies System.Core,System.Drawing,System.Windows.Forms,System.Web.Extensions,UIAutomationClient,UIAutomationTypes,WindowsBase;[FuseJanelas]::Rodar()";

let ajuda = null; // o PowerShell ligado
function ligar() {
  if (ajuda) return ajuda;
  const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-MTA', '-ExecutionPolicy', 'Bypass', '-Command', LIGAR], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const a = { proc, seq: 0, espera: new Map(), ultimo: Date.now() };
  let resto = '', erros = '';
  proc.stdout.setEncoding('utf8').on('data', (d) => { const p = (resto + d).split('\n'); resto = p.pop(); for (const l of p) { let m; try { m = JSON.parse(l); } catch { continue; } const e = a.espera.get(m.n); a.espera.delete(m.n); if (m.ok) e?.ok(m.dados); else e?.no(new Error(String(m.erro).slice(0, 300))); } });
  proc.stderr.setEncoding('utf8').on('data', (d) => { erros = (erros + d).slice(-600); });
  proc.stdin.on('error', () => {});
  const caiu = () => { if (ajuda === a) ajuda = null; for (const e of a.espera.values()) e.no(new Error(erros.trim().slice(0, 200) || 'O controle das janelas parou. Tente de novo.')); a.espera.clear(); };
  proc.on('error', caiu); proc.on('close', caiu);
  proc.stdin.write(`${Buffer.from(CODIGO, 'utf8').toString('base64')}\n`);
  return (ajuda = a);
}
function pedir(f, q = {}, prazo = 25_000) {
  const a = ligar(), n = ++a.seq;
  a.ultimo = Date.now();
  return new Promise((ok, no) => {
    const t = setTimeout(() => { a.proc.kill(); }, prazo); // travou: o próximo pedido liga outro
    a.espera.set(n, { ok: (v) => { clearTimeout(t); ok(v); }, no: (e) => { clearTimeout(t); no(e); } });
    a.proc.stdin.write(`${JSON.stringify({ ...q, n, f }).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}\n`);
  });
}
setInterval(() => { if (ajuda && !ajuda.espera.size && Date.now() - ajuda.ultimo > 5 * 60_000) ajuda.proc.stdin.end(); }, 60_000).unref();

const idDe = (v) => { if (!/^\d{1,18}$/.test(String(v))) throw new Error('Janela inválida.'); return String(v); };
const fracao = (v) => { const n = Number(v); if (!(n >= 0 && n <= 1)) throw new Error('Posição inválida.'); return n; };
const COMO = new Set(['', 'duplo', 'direito']);
const como = (v) => { const c = String(v || ''); if (!COMO.has(c)) throw new Error('Toque inválido.'); return c; };
const TECLAS = new Set(['enter', 'esc', 'tab', 'shift+tab', 'backspace', 'delete', 'up', 'down', 'left', 'right', 'home', 'end', 'page_up', 'page_down', 'f5', 'ctrl+c', 'ctrl+v', 'ctrl+x', 'ctrl+a', 'ctrl+z', 'ctrl+s', 'ctrl+f', 'ctrl+t', 'ctrl+w', 'ctrl+l', 'ctrl+enter', 'alt+left']);
// Fechar à força estes derruba o Windows, o acesso remoto ou as conversas abertas.
const PROTEGIDOS = /^(explorer|dwm|winlogon|csrss|ApplicationFrameHost|powershell|pwsh|WindowsTerminal|conhost|node|python|pythonw|claude|codex|agy|Code)$/i;

const janelas = async () => ({ janelas: await pedir('lista') });
// O celular saiu sem avisar (tela apagada, sem internet): a janela volta ao tamanho de antes.
const ajustadas = new Map(); // id -> última vez que o celular olhou
setInterval(() => { for (const [id, em] of ajustadas) if (Date.now() - em > 2 * 60_000) { ajustadas.delete(id); if (ajuda) pedir('soltar', { id }).catch(() => {}); } }, 15_000).unref();
async function janela({ id, acao, w, h }) {
  const j = { id: idDe(id) };
  if (acao === 'caber') {
    if (!(w >= 200 && w <= 4000 && h >= 200 && h <= 4000)) throw new Error('Medida inválida.');
    ajustadas.set(j.id, Date.now());
    return pedir('caber', { ...j, w: Number(w), h: Number(h) });
  }
  if (acao === 'soltar') { ajustadas.delete(j.id); return pedir('soltar', j); }
  if (['focar', 'minimizar', 'maximizar', 'fechar'].includes(acao)) return pedir(acao, j);
  if (acao !== 'forcar') throw new Error('Ação desconhecida.');
  const a = (await pedir('lista')).find((x) => x.id === j.id);
  if (!a) return { fechou: true };
  if (PROTEGIDOS.test(a.exe)) throw new Error(`${a.programa} não pode ser fechado à força por aqui: derrubaria o acesso remoto ou o que está rodando nele.`);
  await new Promise((ok) => execFile('taskkill.exe', ['/PID', String(a.pid), '/T', '/F'], { windowsHide: true, timeout: 15_000 }, () => ok()));
  const ficou = (await pedir('lista')).some((x) => x.id === j.id);
  if (ficou) throw new Error('O Windows não deixou fechar este programa.');
  return { fechou: true };
}
// `marca`: a imagem que o celular já tem; igual a ela, não viaja de novo.
async function verJanela({ id, larg, marca }) {
  if (ajustadas.has(String(id))) ajustadas.set(String(id), Date.now());
  const r = await pedir('ver', { id: idDe(id), larg: Math.min(Math.max(Number(larg) || 1200, 400), 2000) }), nova = crypto.createHash('md5').update(r.imagem).digest('hex');
  return nova === marca ? { igual: true } : { ...r, marca: nova };
}
async function controlesJanela({ id }) {
  const j = { id: idDe(id) }, r = await pedir('controles', j);
  if (r.itens.length >= 30) return r;
  const a = (await pedir('lista')).find((x) => x.id === j.id);
  if (!/^(chrome|msedge|opera|brave)$/i.test(a?.exe || '')) return r;
  await new Promise((ok) => setTimeout(ok, 1200)); // o navegador só monta a lista da página depois do primeiro pedido
  return pedir('controles', j);
}
const usarControle = ({ id, i, nome, como: c }) => pedir('usar', { id: idDe(id), i: Number(i) | 0, nome: String(nome || ''), como: como(c) });
const tocarJanela = ({ id, x, y, como: c }) => pedir('tocar', { id: idDe(id), x: fracao(x), y: fracao(y), como: como(c) });
const rolarJanela = ({ id, x = 0.5, y = 0.5, dy }) => pedir('rolar', { id: idDe(id), x: fracao(x), y: fracao(y), dy: Math.min(Math.max(Math.trunc(Number(dy)) || 0, -20), 20) });
function escreverJanela({ id, texto, tecla }) {
  if (tecla) { if (!TECLAS.has(tecla)) throw new Error('Tecla desconhecida.'); return pedir('tecla', { id: idDe(id), k: tecla }); }
  const s = String(texto || '');
  if (!s || s.length > 5000) throw new Error('Escreva o texto.');
  return pedir('texto', { id: idDe(id), s }, 60_000);
}

// ---- Programas do menu Iniciar ----
let guardados = { em: 0, lista: [] };
async function programas() {
  if (Date.now() - guardados.em < 10 * 60_000) return { programas: guardados.lista };
  const out = await new Promise((ok, no) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress'], { windowsHide: true, timeout: 30_000, maxBuffer: 8e6, encoding: 'utf8' }, (e, o) => (e ? no(new Error('Não consegui ler os programas do computador.')) : ok(o))));
  const vistos = new Set();
  const lista = [].concat(JSON.parse(out)).filter((p) => p?.Name && p.AppID && !/^https?:|uninstall|desinstalar/i.test(`${p.AppID} ${p.Name}`) && !vistos.has(p.AppID) && vistos.add(p.AppID)).map((p) => ({ nome: p.Name, id: p.AppID })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  guardados = { em: Date.now(), lista };
  return { programas: lista };
}
// Só o que está no menu Iniciar. Devolve a janela que apareceu, para o celular já abrir nela.
async function abrirPrograma({ id }) {
  const p = (await programas()).programas.find((x) => x.id === id);
  if (!p) throw new Error('Não achei este programa no computador.');
  const antes = new Set((await pedir('lista')).map((x) => x.id));
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(ELECTRON_|VSCODE_|CLAUDE)/i.test(k)) delete env[k];
  spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe'), [`shell:AppsFolder\\${p.id}`], { detached: true, stdio: 'ignore', env, cwd: os.homedir() }).on('error', () => {}).unref();
  for (let i = 0; i < 24; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const l = await pedir('lista'), nova = l.find((x) => !antes.has(x.id)) || (i > 5 && l.find((x) => x.frente && x.titulo.toLowerCase().includes(p.nome.toLowerCase())));
    if (nova) return { nome: p.nome, janela: nova.id };
  }
  return { nome: p.nome, janela: null };
}
const pararTudo = () => { const p = ajuda?.proc; if (p) { p.stdin.end(); setTimeout(() => p.kill(), 3000).unref(); } }; // ao sair, devolve o tamanho das janelas

module.exports = { janelas, janela, verJanela, controlesJanela, usarControle, tocarJanela, rolarJanela, escreverJanela, programas, abrirPrograma, pararTudo };
