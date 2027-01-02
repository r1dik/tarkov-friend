# A window titled like the game with two items on it, cut from a real screenshot of the game at half its size (4K drawn
# for a 1080p screen). When the mouse has been on an item for -Delay ms, the item's name box comes up with its bottom
# left corner at the pointer, the way the game does it, and goes when the mouse leaves.
# -Items 'left,top,x,y,name;...': where the item is in the screenshot, where it goes on the screen, and its full name.
param([string]$Picture, [string]$Items, [int]$Delay = 600)
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System; using System.Drawing; using System.Drawing.Drawing2D; using System.Windows.Forms;
public class LootWindow : Form {
  Image pic; string[][] items; int delay, over = -1; DateTime since; bool up; Point at;
  const int Src = 131, Size1 = 65;
  public LootWindow(string file, string list, int ms) {
    pic = Image.FromFile(file); delay = ms;
    items = Array.ConvertAll(list.Split(';'), s => s.Split(new char[] { ',' }, 5));
    Text = "EscapeFromTarkov"; FormBorderStyle = FormBorderStyle.None; StartPosition = FormStartPosition.Manual;
    Bounds = Screen.PrimaryScreen.Bounds; BackColor = Color.FromArgb(9, 10, 10); DoubleBuffered = true;
    Timer t = new Timer(); t.Interval = 20; t.Tick += (o, e) => Look(); t.Start();
  }
  Rectangle Box(string[] i) { return new Rectangle(int.Parse(i[2]), int.Parse(i[3]), Size1, Size1); }
  void Look() {
    Point c = PointToClient(Cursor.Position);
    int now = Array.FindIndex(items, i => Box(i).Contains(c));
    if (now != over) { over = now; since = DateTime.UtcNow; }
    bool show = over >= 0 && (DateTime.UtcNow - since).TotalMilliseconds >= delay;
    if (show != up || (show && c != at)) { up = show; at = c; Invalidate(); }
  }
  protected override void OnPaint(PaintEventArgs e) {
    Graphics g = e.Graphics;
    g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.PixelOffsetMode = PixelOffsetMode.HighQuality;
    foreach (string[] i in items) g.DrawImage(pic, Box(i), new Rectangle(int.Parse(i[0]), int.Parse(i[1]), Src, Src), GraphicsUnit.Pixel);
    if (!up) return;
    g.PixelOffsetMode = PixelOffsetMode.Default;
    using (Font f = new Font("Arial", 14, GraphicsUnit.Pixel)) {
      int w = (int)g.MeasureString(items[over][4], f).Width + 34, h = 39;
      Rectangle r = new Rectangle(at.X + 3, at.Y - h - 1, w, h);
      g.FillRectangle(Brushes.Black, r);
      using (Pen p = new Pen(Color.FromArgb(82, 89, 90))) g.DrawRectangle(p, r);
      using (Brush b = new SolidBrush(Color.FromArgb(200, 200, 200))) g.DrawString(items[over][4], f, b, r.X + 17, r.Y + 11);
    }
  }
}
'@
[System.Windows.Forms.Application]::Run((New-Object LootWindow($Picture, $Items, $Delay)))
