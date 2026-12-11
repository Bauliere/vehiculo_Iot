import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const colors = {
  ochre: [0xe4a128, .22, .63], edge: [0xffc34b, .18, .48], gold: [0xb87318, .43, .44],
  steel: [0x39444c, .45, .65], ribs: [0x64737b, .42, .57], black: [0x21282c, .2, .52],
  rubber: [0x14191e, .03, .85], tread: [0x232a30, .04, .76], silver: [0xb0bdc2, .65, .32],
  glass: [0x253e48, .38, .31], ivory: [0xf1ead9, .05, .72], cat: [0xa8a8a9, 0, .96],
  stripe: [0x57585d, 0, .93], eyes: [0x111014, .05, .22], red: [0xae202d, 0, .75],
  plate: [0x182c47, .09, .72], headlight: [0xb9c8c9, .08, .29], taillight: [0x7e2127, .08, .38],
};

function node(parent, name, xyz = [0, 0, 0]) {
  const item = new T.Group();
  item.name = name;
  item.position.set(...xyz);
  parent.add(item);
  return item;
}

function writer(parent, materials) {
  const batches = new Map();
  const record = (...primitive) => parent.userData.cad?.push(primitive);
  function add(geometry, material, xyz, scale = [1, 1, 1], rotation = new T.Euler()) {
    if (geometry.index) {
      const indexed = geometry;
      geometry = indexed.toNonIndexed();
      indexed.dispose();
    }
    geometry.deleteAttribute('uv');
    geometry.applyMatrix4(new T.Matrix4().compose(new T.Vector3(...xyz),
      new T.Quaternion().setFromEuler(rotation), new T.Vector3(...scale)));
    if (!batches.has(material)) batches.set(material, []);
    batches.get(material).push(geometry);
  }
  function box(material, xyz, size, angle = 0) {
    record('box', material, xyz, size, angle);
    add(new T.BoxGeometry(), material, xyz, size, new T.Euler(0, 0, angle));
  }
  function oval(material, xyz, size, angle = 0) {
    add(new T.SphereGeometry(1, 12, 8), material, xyz, size, new T.Euler(0, 0, angle));
  }
  function prism(material, points, z, depth) {
    record('prism', material, points, z, depth);
    const shape = new T.Shape(points.map(point => new T.Vector2(...point)));
    const mesh = new T.ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 1, curveSegments: 1 });
    mesh.clearGroups();
    add(mesh, material, [0, 0, z]);
  }
  function rod(material, a, b, radius, segments = 8, topRadius = radius) {
    record('rod', material, a, b, radius, segments, topRadius);
    const start = new T.Vector3(...a);
    const end = new T.Vector3(...b);
    const axis = end.clone().sub(start);
    const rotation = new T.Euler().setFromQuaternion(new T.Quaternion()
      .setFromUnitVectors(new T.Vector3(0, 1, 0), axis.clone().normalize()));
    add(new T.CylinderGeometry(topRadius, radius, axis.length(), segments), material,
      start.add(end).multiplyScalar(.5).toArray(), undefined, rotation);
  }
  function finish() {
    for (const [name, geometries] of batches) {
      const merged = mergeGeometries(geometries);
      const mesh = new T.Mesh(merged, materials[name]);
      mesh.name = name;
      mesh.castShadow = !['headlight', 'taillight'].includes(name);
      mesh.receiveShadow = true;
      parent.add(mesh);
      for (const geometry of geometries) geometry.dispose();
    }
  }
  return { box, oval, prism, rod, finish };
}

const letters = {
  L: [[0, 1, 0, 0], [0, 0, 1, 0]],
  I: [[.5, 0, .5, 1]],
  A: [[0, 0, .5, 1], [.5, 1, 1, 0], [.23, .42, .77, .42]],
  N: [[0, 0, 0, 1], [0, 1, 1, 0], [1, 0, 1, 1]],
  X: [[0, 0, 1, 1], [0, 1, 1, 0]],
  G: [[1, 1, 0, 1], [0, 1, 0, 0], [0, 0, 1, 0], [1, 0, 1, .48], [1, .48, .53, .48]],
};
function stencil(w, text, origin, width, front) {
  for (const [i, letter] of Array.from(text).entries()) {
    for (const [x1, y1, x2, y2] of letters[letter] ?? []) {
      const position = (x, y) => front ? [origin[0], origin[1] + y * width * 1.55, origin[2] - (i * 1.45 + x) * width]
        : [origin[0] + (i * 1.45 + x) * width, origin[1] + y * width * 1.55, origin[2]];
      w.rod('ivory', position(x1, y1), position(x2, y2), width * .08, 4);
    }
  }
}

function buildChassis(w) {
  w.box('black', [-.12, .67, 0], [4.55, .35, 1.86]);
  w.prism('ochre', [[-2.45, .82], [-2.2, 1.52], [.75, 1.56], [2.55, 1.4], [2.55, .53],
    [2.15, .53], [1.92, 1.05], [.66, 1.08], [.35, .66], [-.88, .66], [-1.22, 1.02], [-2.05, 1.02]], -.94, 1.88);
  w.box('steel', [2.53, .67, 0], [.23, .31, 2.6]);
  w.box('ribs', [2.65, .59, 0], [.035, .04, 2.46]);
  w.box('ochre', [1.15, 1.43, 0], [2.55, .22, 2.58]);
  w.box('gold', [-2.32, .84, 0], [.2, .25, 1.96]);
  w.box('ochre', [2.42, 1.48, -.23], [.34, 1.27, 1.15]);
  w.box('steel', [2.60, 1.49, -.23], [.08, 1.06, .97]);
  for (let i = 0; i < 8; i++) {
    w.box('ribs', [2.646, 1.02 + i * .132, -.23], [.023, .025, .94]);
    for (let j = 0; j < 8; j++) {
      w.box('black', [2.657, 1.075 + i * .132, -.62 + (j + (i % 2) * .35) * .105],
        [.012, .028, .062]);
    }
  }
  w.rod('black', [.86, 2.02, -.64], [1.72, 2.02, -.64], .22, 12);
  w.rod('steel', [1.76, 1.84, -.84], [1.76, 2.38, -.84], .077, 10);
  w.rod('steel', [1.76, 2.38, -.84], [1.94, 2.4, -.84], .076);
  for (const side of [-1, 1]) {
    const z = side * 1.25;
    w.box('gold', [.96, 1.36, z], [1.57, .2, .18]);
    w.box('steel', [-.05, .85, side * 1.04], [.55, .4, .2]);
    w.rod('black', [.12, 1.5, z], [.12, 2.0, z], .028);
    w.rod('black', [1.69, 1.52, z], [1.69, 2.0, z], .028);
    w.rod('black', [.12, 2, z], [1.69, 2, z], .028);
    w.rod('black', [.12, 1.77, z], [1.69, 1.77, z], .024);
    w.rod('black', [1.69, 2, z], [2.62, .88, z], .031);
    w.rod('black', [1.69, 2, side * .88], [2.62, .88, side * .88], .03);
    for (let step = 0; step < 4; step++) {
      w.box('steel', [2.48 - step * .162, .87 + step * .15, side * 1.065], [.19, .054, .34]);
    }
    w.box('rubber', [2.652, .72, side * .94], [.04, .16, .35]);
    w.rod('red', [2.669, .72, side * 1.01], [2.691, .72, side * 1.01], .051, 12);
    w.box('black', [2.31, 1.62, side * .98], [.18, .28, .29]);
    w.box('black', [-2.43, .83, side * .78], [.12, .21, .36]);
  }
  w.box('plate', [1.05, 1.38, 1.35], [.59, .167, .032]);
  stencil(w, 'LX', [.92, 1.325, 1.371], .075, false);
}

function buildCab(w) {
  w.box('black', [1.26, 1.62, .65], [1.21, .23, 1.03]);
  w.box('steel', [1.08, 2.54, .65], [1.05, .115, 1.05]);
  w.box('glass', [.596, 2.06, .65], [.045, .85, 1.02]);
  w.box('glass', [1.13, 2.04, .15], [1, .82, .042]);
  w.box('black', [.86, 1.89, .66], [.18, .48, .49]);
  w.box('steel', [1.58, 1.8, .65], [.36, .17, .89]);
  for (const z of [.14, 1.16]) {
    w.rod('black', [.60, 1.65, z], [.60, 2.55, z], .062);
    w.rod('steel', [1.86, 1.65, z], [1.57, 2.55, z], .054);
    w.rod('steel', [1.26, 1.69, z], [1.18, 2.54, z], .028);
  }
  w.rod('black', [1.9, 1.66, .14], [1.9, 1.66, 1.16], .048);
  w.rod('steel', [1.72, 1.83, 1.13], [1.76, 2.21, 1.42], .025);
  w.box('black', [1.73, 2.22, 1.44], [.12, .26, .09]);
}

function buildMeimei(w) {
  w.oval('cat', [-.04, .15, -.04], [.22, .31, .24]);
  w.oval('ivory', [.10, .14, .04], [.13, .26, .19]);
  w.oval('cat', [0, .43, .01], [.24, .213, .255]);
  w.oval('ivory', [.20, .375, .095], [.064, .077, .11]);
  w.oval('ivory', [.23, .365, -.025], [.056, .069, .076]);
  w.oval('eyes', [.258, .403, .045], [.034, .025, .038]);
  for (const [x, z] of [[.202, -.108], [.166, .179]]) {
    w.oval('eyes', [x, .47, z], [.065, .071, .065]);
    w.oval('ivory', [x + .043, .495, z + .026], [.019, .017, .018]);
  }
  for (let i = 0; i < 3; i++) {
    w.rod('stripe', [-.008 - i * .047, .39 - i * .058, .256],
      [-.11 - i * .035, .431 - i * .05, .233], .018, 5);
    w.rod('stripe', [.21 - i * .073, .423, -.132 - i * .038],
      [.14 - i * .054, .46, -.194 - i * .028], .014, 5);
  }
  w.oval('ivory', [-.021, .578, .014], [.254, .076, .269], .11);
  w.rod('red', [-.026, .613, .011], [-.12, .77, .007], .231, 14, .115);
  w.rod('red', [-.12, .77, .007], [-.294, .701, .029], .115, 12, .021);
  w.oval('ivory', [-.292, .696, .031], [.068, .067, .069]);
  w.rod('cat', [.067, .13, .151], [.239, .319, .249], .086);
  w.oval('cat', [.278, .337, .266], [.10, .117, .079], -.19);
  w.oval('stripe', [.304, .315, .331], [.048, .04, .018], -.18);
  for (let i = 0; i < 4; i++) {
    w.oval('eyes', [.229 + i * .038, .382 + (i === 1 || i === 2 ? .014 : 0), .321], [.019, .024, .016]);
  }
}

function buildBed(w) {
  w.prism('gold', [[-.68, .03], [2.28, -.035], [3.18, .79], [4.19, .83], [4.26, .68],
    [3.27, .61], [2.43, -.17], [-.68, -.155]], -1.28, 2.56);
  w.box('steel', [.85, .065, 0], [3.03, .078, 2.39]);
  w.prism('ochre', [[2.22, .02], [3.17, .97], [3.37, .97], [2.44, .02]], -1.27, 2.54);
  w.prism('ochre', [[3.17, .83], [4.63, .83], [4.63, 1.015], [3.26, 1.055]], -1.35, 2.70);
  w.box('edge', [4.564, 1.02, 0], [.096, .067, 2.67]);
  w.box('plate', [4.64, .935, 0], [.03, .14, 1.35]);
  stencil(w, 'LIAN XING', [4.661, .883, .545], .085, true);
  for (const side of [-1, 1]) {
    const z = side * 1.23;
    w.prism('steel', [[-.66, .115], [-.57, .62], [2.69, .67], [2.26, .115]], z - .046, .092);
    w.box('ribs', [1.03, .645, z], [3.37, .067, .128], .013);
    w.rod('edge', [-.68, .07, z], [2.25, .015, z], .055, 5);
    w.rod('ochre', [2.25, .015, z], [3.18, .926, z], .071, 5);
    for (const x of [-.15, .54, 1.22, 1.94]) {
      w.rod('ribs', [x, .12, z + side * .052], [x + .145, .62, z + side * .052], .023, 5);
    }
  }
  for (let i = 0; i < 5; i++) w.box('ochre', [.01 + i * .61, -.151, 0], [.09, .07, 2.43]);
}

function buildWheel(w, side) {
  const z = side * .292;
  w.rod('rubber', [0, 0, -.255], [0, 0, .255], .685, 24);
  w.rod('tread', [0, 0, z - side * .064], [0, 0, z], .672, 24, .59);
  w.rod('gold', [0, 0, z - side * .013], [0, 0, z + side * .064], .421, 24);
  w.rod('edge', [0, 0, z + side * .055], [0, 0, z + side * .078], .365, 24);
  w.rod('ochre', [0, 0, z + side * .073], [0, 0, z + side * .083], .272, 20);
  w.rod('gold', [0, 0, z + side * .08], [0, 0, z + side * .142], .135, 12, .10);
  for (let i = 0; i < 16; i++) {
    const angle = i * Math.PI / 8;
    w.box('tread', [Math.cos(angle) * .684, Math.sin(angle) * .684, 0],
      [.074, .152, .453], angle);
    if (i % 2 === 0) {
      const x = .311 * Math.cos(angle);
      const y = .311 * Math.sin(angle);
      w.rod('gold', [x, y, z + side * .077], [x, y, z + side * .101], .021, 6);
    }
  }
}

export function buildTruck({ recordCad = false } = {}) {
  const materials = Object.fromEntries(Object.entries(colors).map(([name, [color, metalness, roughness]]) =>
    [name, new T.MeshStandardMaterial({ name, color, metalness, roughness })]));
  const part = parent => {
    if (recordCad) parent.userData.cad = [];
    return writer(parent, materials);
  };
  const root = new T.Group();
  root.name = 'lx_vehicle';
  const body = node(root, 'chassis');
  const chassis = part(body);
  buildChassis(chassis);
  chassis.finish();
  const cab = part(node(body, 'cab'));
  buildCab(cab);
  cab.finish();
  const driverNode = node(body, 'mei_mei', [1.13, 1.73, .80]);
  driverNode.rotation.y = -.43;
  const driver = part(driverNode);
  buildMeimei(driver);
  driver.finish();
  const bedPivot = node(body, 'dump_bed_pivot', [-1.95, 1.53, 0]);
  const bed = part(bedPivot);
  buildBed(bed);
  bed.finish();
  const wheels = [];
  const pistons = [];
  for (const [side, name] of [[-1, 'left'], [1, 'right']]) {
    for (const [axle, x] of [['front', 1.25], ['rear', -1.48]]) {
      const pivot = node(body, 'wheel_' + axle + '_' + name, [x, .73, side * 1.10]);
      const spin = node(pivot, 'spin');
      const wheel = part(spin);
      buildWheel(wheel, side);
      wheel.finish();
      wheels.push({ pivot, spin, front: axle === 'front', side });
    }
    const barrel = node(body, 'hydraulic_' + name);
    const rod = node(barrel, 'chrome');
    const outer = writer(barrel, materials);
    const inner = writer(rod, materials);
    outer.rod('black', [0, 0, 0], [0, .79, 0], .088, 10);
    inner.rod('silver', [0, 0, 0], [0, 1, 0], .049, 10);
    outer.finish();
    inner.finish();
    pistons.push({ barrel, rod, base: new T.Vector3(.07, .81, side * .85),
      anchor: new T.Vector3(1.02, -.09, side * .85) });
  }
  const lights = part(node(body, 'lights'));
  for (const side of [-1, 1]) {
    lights.rod('headlight', [2.405, 1.62, side * .98], [2.465, 1.62, side * .98], .100, 12);
    lights.rod('headlight', [2.675, .72, side * .87], [2.698, .72, side * .87], .049, 12);
    lights.rod('taillight', [-2.46, .84, side * .78], [-2.511, .84, side * .78], .067, 12);
  }
  lights.finish();
  return { root, bedPivot, pistons, wheels, materials };
}

export function poseTruck(truck, pose, x = pose.x, z = pose.z) {
  truck.root.position.set(x, 0, z);
  truck.root.rotation.y = pose.yaw;
  truck.bedPivot.rotation.z = pose.bed;
  for (const { pivot, spin, front, side } of truck.wheels) {
    pivot.rotation.y = front ? pose.steer : 0;
    spin.rotation.z = side > 0 ? pose.rightWheel : pose.leftWheel;
  }
  const end = new T.Vector3();
  const axis = new T.Vector3();
  const up = new T.Vector3(0, 1, 0);
  for (const { barrel, rod, base, anchor } of truck.pistons) {
    end.copy(anchor).applyAxisAngle(hingeAxis, pose.bed).add(truck.bedPivot.position);
    axis.subVectors(end, base);
    const length = axis.length();
    barrel.position.copy(base);
    barrel.quaternion.setFromUnitVectors(up, axis.normalize());
    rod.position.y = .52;
    rod.scale.y = Math.max(.001, length - .52);
  }
  const illumination = pose.lights === true;
  truck.materials.headlight.emissive.setHex(illumination ? 0xffe6ac : 0x000000);
  truck.materials.headlight.emissiveIntensity = illumination ? 3 : 0;
  truck.materials.taillight.emissive.setHex(illumination ? 0xec252e : 0x000000);
  truck.materials.taillight.emissiveIntensity = illumination ? 1.2 : 0;
}

const hingeAxis = new T.Vector3(0, 0, 1);
