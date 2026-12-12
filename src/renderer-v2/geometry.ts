// Authored wireframes from the original homepage instrument.
import type { Shape } from "./score";

interface Point {
  x: number;
  y: number;
}

export interface Point3D extends Point {
  z: number;
}

interface Curve3D {
  points: Point3D[];
}

function mix(from: number, to: number, amount: number) {
  return from + (to - from) * amount;
}

function sampledCurve3D(
  samples: number,
  pointAt: (amount: number) => Point3D,
  closed = true,
): Curve3D {
  const pointCount = closed ? samples + 1 : samples;
  const divisor = closed ? samples : samples - 1;

  return {
    points: Array.from({ length: pointCount }, (_, index) =>
      pointAt(index / divisor),
    ),
  };
}

function prismScene(
  sides: number,
  radius: number,
  depth: number,
  innerRadius?: number,
): Curve3D[] {
  const vertexCount = innerRadius === undefined ? sides : sides * 2;
  const start = sides === 4 ? -Math.PI / 4 : -Math.PI / 2;
  const vertices = Array.from({ length: vertexCount }, (_, index) => {
    const angle = start + (index * Math.PI * 2) / vertexCount;
    const vertexRadius =
      innerRadius !== undefined && index % 2 === 1 ? innerRadius : radius;
    return {
      x: Math.cos(angle) * vertexRadius,
      y: Math.sin(angle) * vertexRadius,
    };
  });

  const face = (z: number): Curve3D => ({
    points: [
      ...vertices.map((point) => ({ ...point, z })),
      { ...vertices[0], z },
    ],
  });

  return [
    face(-depth),
    face(depth),
    ...vertices.map((point) => ({
      points: [
        { ...point, z: -depth },
        { ...point, z: depth },
      ],
    })),
  ];
}

function waveScene(): Curve3D[] {
  const wavePoint = (amount: number, strand: number): Point3D => {
    const phase = amount * Math.PI * 4;
    return {
      x: mix(-0.78, 0.78, amount),
      y: Math.sin(phase + strand * 0.16) * 0.25,
      z: strand * 0.105,
    };
  };

  return [
    ...[-3, -2, -1, 0, 1, 2, 3].map((strand) =>
      sampledCurve3D(84, (amount) => wavePoint(amount, strand), false),
    ),
    ...Array.from({ length: 17 }, (_, index) => {
      const amount = index / 16;
      return {
        points: [wavePoint(amount, -3), wavePoint(amount, 3)],
      };
    }),
  ];
}

function torusScene(): Curve3D[] {
  const majorRadius = 0.48;
  const minorRadius = 0.25;
  const torusPoint = (u: number, v: number): Point3D => ({
    x: (majorRadius + minorRadius * Math.cos(v)) * Math.cos(u),
    y: minorRadius * Math.sin(v),
    z: (majorRadius + minorRadius * Math.cos(v)) * Math.sin(u),
  });

  return [
    ...Array.from({ length: 6 }, (_, index) => {
      const v = (index / 6) * Math.PI * 2;
      return sampledCurve3D(64, (amount) =>
        torusPoint(amount * Math.PI * 2, v),
      );
    }),
    ...Array.from({ length: 12 }, (_, index) => {
      const u = (index / 12) * Math.PI * 2;
      return sampledCurve3D(28, (amount) =>
        torusPoint(u, amount * Math.PI * 2),
      );
    }),
  ];
}

function pyramidScene(): Curve3D[] {
  const base = Array.from({ length: 3 }, (_, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / 3;
    return {
      x: Math.cos(angle) * 0.62,
      y: -0.42,
      z: Math.sin(angle) * 0.62,
    };
  });
  const apex = { x: 0, y: 0.68, z: 0 };

  return [
    { points: [...base, base[0]] },
    ...base.map((point) => ({ points: [point, apex] })),
  ];
}

function octahedronScene(): Curve3D[] {
  const top = { x: 0, y: 0.72, z: 0 };
  const bottom = { x: 0, y: -0.72, z: 0 };
  const ring = [
    { x: 0.62, y: 0, z: 0 },
    { x: 0, y: 0, z: 0.62 },
    { x: -0.62, y: 0, z: 0 },
    { x: 0, y: 0, z: -0.62 },
  ];

  return [
    { points: [...ring, ring[0]] },
    ...ring.flatMap((point) => [
      { points: [top, point] },
      { points: [bottom, point] },
    ]),
  ];
}

function icosahedronScene(): Curve3D[] {
  const phi = (1 + Math.sqrt(5)) / 2;
  const rawVertices: Point3D[] = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
  ].map(([x, y, z]) => ({ x: x * 0.38, y: y * 0.38, z: z * 0.38 }));
  const edgeLength = Math.hypot(
    rawVertices[0].x - rawVertices[1].x,
    rawVertices[0].y - rawVertices[1].y,
    rawVertices[0].z - rawVertices[1].z,
  );

  return rawVertices.flatMap((from, index) =>
    rawVertices.slice(index + 1).flatMap((to) =>
      Math.abs(Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z) - edgeLength) < 0.001
        ? [{ points: [from, to] }]
        : [],
    ),
  );
}

function mobiusScene(): Curve3D[] {
  const stripPoint = (amount: number, width: number): Point3D => {
    const theta = amount * Math.PI * 2;
    const offset = width * 0.26;
    return {
      x: (0.5 + offset * Math.cos(theta / 2)) * Math.cos(theta),
      y: offset * Math.sin(theta / 2),
      z: (0.5 + offset * Math.cos(theta / 2)) * Math.sin(theta),
    };
  };

  return [
    ...[-1, 0, 1].map((width) => sampledCurve3D(96, (amount) => stripPoint(amount, width))),
    ...Array.from({ length: 17 }, (_, index) => {
      const amount = index / 16;
      return { points: [stripPoint(amount, -1), stripPoint(amount, 1)] };
    }),
  ];
}

function knotScene(): Curve3D[] {
  return [-0.035, 0, 0.035].map((offset) =>
    sampledCurve3D(108, (amount) => {
      const theta = amount * Math.PI * 2;
      const minorRadius = 0.19 + offset;
      const ring = 0.49 + minorRadius * Math.cos(theta * 3);
      return {
        x: ring * Math.cos(theta * 2),
        y: minorRadius * Math.sin(theta * 3),
        z: ring * Math.sin(theta * 2),
      };
    }),
  );
}

function helixScene(): Curve3D[] {
  const helixPoint = (amount: number, rail: number): Point3D => {
    const theta = amount * Math.PI * 6;
    const radius = 0.46 + rail * 0.035;
    return {
      x: Math.cos(theta) * radius,
      y: mix(-0.7, 0.7, amount),
      z: Math.sin(theta) * radius,
    };
  };

  return [
    ...[-1, 0, 1].map((rail) =>
      sampledCurve3D(120, (amount) => helixPoint(amount, rail), false),
    ),
    ...Array.from({ length: 19 }, (_, index) => {
      const amount = index / 18;
      return {
        points: [helixPoint(amount, -1), helixPoint(amount, 1)],
      };
    }),
  ];
}

function orbitScene(): Curve3D[] {
  const orbitalCircle = (amount: number, tilt: number): Point3D => {
    const theta = amount * Math.PI * 2;
    return {
      x: Math.cos(theta) * 0.68,
      y: Math.sin(theta) * Math.cos(tilt) * 0.68,
      z: Math.sin(theta) * Math.sin(tilt) * 0.68,
    };
  };

  return [
    ...[0, Math.PI / 3, -Math.PI / 3].map((tilt) =>
      sampledCurve3D(72, (amount) => orbitalCircle(amount, tilt)),
    ),
    sampledCurve3D(108, (amount) => {
      const theta = amount * Math.PI * 2;
      return {
        x: Math.cos(theta * 3) * 0.58,
        y: Math.sin(theta) * 0.5,
        z: Math.sin(theta * 3) * 0.58,
      };
    }),
  ];
}

export const scenes: Partial<Record<Shape, Curve3D[]>> = {
  wave: waveScene(),
  circle: torusScene(),
  triangle: pyramidScene(),
  square: prismScene(4, 0.68, 0.48),
  star: prismScene(5, 0.7, 0.25, 0.31),
  hex: prismScene(6, 0.7, 0.3),
  figure8: knotScene(),
  spiral: helixScene(),
  knot: knotScene(),
  orbit: orbitScene(),
  rose: prismScene(5, 0.7, 0.2, 0.34),
  octahedron: octahedronScene(),
  icosahedron: icosahedronScene(),
  mobius: mobiusScene(),
};

export function copyLayout(index: number, count: number) {
  if (count === 2) {
    return {
      center: { x: index === 0 ? -0.5 : 0.5, y: 0 },
      scale: 0.43,
    };
  }

  if (count === 4) {
    return {
      center: {
        x: index % 2 === 0 ? -0.5 : 0.5,
        y: index < 2 ? 0.5 : -0.5,
      },
      scale: 0.4,
    };
  }

  if (count === 8) {
    return {
      center: {
        x: [-0.72, -0.24, 0.24, 0.72][index % 4],
        y: index < 4 ? 0.5 : -0.5,
      },
      scale: 0.2,
    };
  }

  return { center: { x: 0, y: 0 }, scale: 1 };
}
