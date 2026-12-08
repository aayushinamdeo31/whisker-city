/** Source config for the smooth rigged cat base (J-Toastie "Cat", Poly Pizza 8GJbfM8R1A, CC-BY 3.0). Shared by make-cats.mjs. */
export const CAT_SRC = '.asset-cache/cc-by-cand/x/jtoast2.glb';
export const CAT_CFG = {
  rotY: -Math.PI / 2, height: 0.62,
  body: ['Root'], neck: ['Neck'], head: ['Head'], tail: ['Tail01', 'Tail02', 'Tail03', 'Tail04', 'Tail05'],
  legs: {
    a: { up: ['UpperLeftLeg'], lo: ['LowerLeftLeg'], ft: ['LeftAnkle'], ftx: ['LeftFoot'] },
    b: { up: ['UpperRightLeg'], lo: ['LowerRightLeg'], ft: ['RightAnkle'], ftx: ['RightFoot'] },
    c: { up: ['UpperLeftSecondLeg'], lo: ['LowerLeftSecondLeg'], ft: ['LeftSecondAnkle'], ftx: ['LeftSecondFoot'] },
    d: { up: ['UpperRightSecondLeg'], lo: ['LowerRightSecondLeg'], ft: ['RightSecondAnkle'], ftx: ['RightSecondFoot'] },
  },
  detail: ['nose', 'eye_green', 'eye_black'],
};
