/** Engine-neutral car dimensions shared by the physics (PlayerCar), the arcade Car and the views. Car space: +Z forward. */
export const GROUND_Y = -0.75;
export const WHEEL_RADIUS = 0.4;

/** Wheel mount positions (car space, at the suspension rest point): front-left/right first. */
export const WHEEL_POS: [number, number, number][] = [
  [0.82, -0.15, 1.2],
  [-0.82, -0.15, 1.2],
  [0.82, -0.15, -1.2],
  [-0.82, -0.15, -1.2],
];
