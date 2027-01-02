// Loot spots whose height puts them on one floor while the drawing shows them on the next one
// (tools/marker-check.js, Dec 22): each is [x, z, y, floor name or 'ground'] in game metres. Only spots within
// 1 m of their own floor's edge are listed. Regenerate with tools/marker-floors.py from a markers run.
window.MARKER_FLOORS = {
  "customs": [[277.19, -33.48, 8.17, "ground"], [268.26, -40.75, 8.17, "2nd Floor"]],
  "factory": [[-32.96, 58.13, 3.67, "ground"]],
  "shoreline": [[-280.63, -88.33, 2.34, "2nd Floor"]],
  "streets-of-tarkov": [[-18.19, -58.47, 10.43, "ground"], [-21.94, -56.56, 10.56, "ground"], [-22.15, -58.11, 10.58, "ground"], [-20.34, -57.26, 10.37, "ground"], [-21.86, -59.2, 10.84, "ground"], [59.8, 229.76, 10.25, "ground"], [224.02, 396.21, 10.09, "ground"], [227.68, 397.25, 10.14, "ground"], [229.33, 396.25, 10.09, "ground"], [217.41, 398.02, 10.21, "ground"], [211.21, 398.34, 10.34, "ground"], [239.57, 409.1, 10.32, "ground"], [241.29, 410.69, 10.32, "ground"], [234.3, 397.2, 10.24, "ground"], [234.87, 395.19, 10.24, "ground"], [219.21, 397.05, 10.05, "ground"], [-48.49, -151.01, 10.26, "ground"], [-56.56, -153.65, 10.4, "ground"], [-54.43, -145.97, 10.41, "ground"], [126.09, 232.99, 10.64, "ground"], [138.47, 233.01, 10.32, "ground"], [138.39, 231.2, 10.32, "ground"]],
};
