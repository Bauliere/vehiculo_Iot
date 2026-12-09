import { writeFile } from 'node:fs/promises';
import { Box3, Vector3 } from 'three';
import { buildTruck, poseTruck } from './truck-model.js';

const { root, materials, wheels, pistons, bedPivot, ...model } = buildTruck({ recordCad: true });
poseTruck({ root, materials, wheels, pistons, bedPivot, ...model },
  { x: 0, z: 0, yaw: 0, bed: 0, steer: 0, leftWheel: 0, rightWheel: 0, lights: false });
const bounds = new Box3().setFromObject(root, true).getSize(new Vector3());
let triangles = 0;
root.traverse(object => {
  if (object.isMesh) triangles += object.geometry.attributes.position.count / 3;
});

const vec = values => JSON.stringify(values, (_, value) => typeof value === 'number' ? Number(value.toFixed(5)) : value);
const degrees = rad => Number((rad * 180 / Math.PI).toFixed(4));

function primitive([type, material, a, b, c, d, e]) {
  const tint = '#' + materials[material].color.getHexString();
  const prefix = '  color("' + tint + '") ';
  if (type === 'box' || type === 'oval') {
    return prefix + 'translate(' + vec(a) + ') rotate([0,0,' + degrees(c) + ']) ' +
      (type === 'box' ? 'cube(' + vec(b) + ', center=true);'
        : 'scale(' + vec(b) + ') sphere(r=1, $fn=12);');
  }
  if (type === 'prism') {
    return prefix + 'translate([0,0,' + b + ']) linear_extrude(height=' + c +
      ') polygon(' + vec(a) + ');';
  }
  return prefix + 'rod(' + [vec(a), vec(b), c, e, d].join(', ') + ');';
}

function group(name, object) {
  return 'module ' + name + '() {\n' + object.userData.cad.map(primitive).join('\n') + '\n}\n';
}

const body = root.getObjectByName('chassis');
const driver = body.getObjectByName('mei_mei');
const parts = ['chassis', 'cab', 'mei_mei', 'dump_bed_pivot', 'lights'];
const modules = parts.map(name => group(name, root.getObjectByName(name)));
modules.push(group('wheel_right', wheels.find(wheel => wheel.side === 1).spin));
const samplePiston = pistons[0];
const blocks = [
  '// Actividad 5.4. Generado desde docs/assets/twin/truck-model.js.\n' +
  '// Ajusta la longitud al medir el carrito. La longitud inicial es una hipótesis de presentación.\n' +
  'longitud_mm = 300;\nangulo_caja = 0; // [0:58]\nangulo_ruedas = 0; // [-180:180]\n' +
  'pieza = "montaje"; // [montaje,chassis,cab,mei_mei,caja,rueda,luces]\n\n' +
  'module rod(a,b,r1,r2,n) {\n  v = b-a;\n  axis = cross([0,0,1],v);\n' +
  '  translate(a) {\n    if (norm(axis) > 0.00001) rotate(a=acos(v[2]/norm(v)),v=axis) cylinder(h=norm(v),r1=r1,r2=r2,$fn=n);\n' +
  '    else rotate([v[2]<0?180:0,0,0]) cylinder(h=norm(v),r1=r1,r2=r2,$fn=n);\n  }\n}\n',
  ...modules,
  'module wheel(side) {\n  if (side > 0) wheel_right();\n  else mirror([0,0,1]) wheel_right();\n}\n',
  'module montaje() {\n  chassis();\n  cab();\n  translate(' + vec(driver.position.toArray()) + ') rotate([0,' + degrees(driver.rotation.y) + ',0]) mei_mei();\n' +
  '  lights();\n  translate(' + vec(bedPivot.position.toArray()) + ') rotate([0,0,angulo_caja]) dump_bed_pivot();\n' +
  '  for (side=[-1,1]) {\n' +
  '    for (x=[1.25,-1.48]) translate([x,.73,side*1.1]) rotate([0,0,angulo_ruedas]) wheel(side);\n' +
  '    base = ' + vec(samplePiston.base.toArray().slice(0,2)) + ';\n    anchor = ' + vec(samplePiston.anchor.toArray().slice(0,2)) + ';\n' +
  '    top = [cos(angulo_caja)*anchor[0]-sin(angulo_caja)*anchor[1],sin(angulo_caja)*anchor[0]+cos(angulo_caja)*anchor[1]];\n' +
  '    a = [base[0],base[1],side*.85];\n    b = [top[0]-1.95,top[1]+1.53,side*.85];\n    u = (b-a)/norm(b-a);\n' +
  '    color("#21282c") rod(a,a+u*.79,.088,.088,10);\n    color("#b0bdc2") rod(a+u*.52,b,.049,.049,10);\n  }\n}\n',
  'rotate([90,0,0]) scale(longitud_mm/' + bounds.x.toFixed(6) + ') {\n' +
  '  if (pieza == "montaje") montaje();\n  if (pieza == "chassis") chassis();\n' +
  '  if (pieza == "cab") cab();\n  if (pieza == "mei_mei") mei_mei();\n' +
  '  if (pieza == "caja") dump_bed_pivot();\n  if (pieza == "rueda") wheel_right();\n  if (pieza == "luces") lights();\n}\n',
];
await writeFile(new URL('../../../docs/guia/5_4/maquina-de-carga.scad', import.meta.url), blocks.join('\n'));
console.log({ triangles, bounds: vec(bounds.toArray()) });
