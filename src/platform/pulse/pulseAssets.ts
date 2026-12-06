import avidusImg from '../../assets/avidus_clean.png';
import cr2032Img from '../../assets/cr2032_holder.png';
import ipemPcbImg from '../../assets/ipem_plus_pcb.png';
import tx3wImg from '../../assets/tx3w.png';
import btnRef from '../../assets/refs/btn.png';
import cap104Ref from '../../assets/refs/cap104.png';
import capelRef from '../../assets/refs/capel.png';
import dpstRef from '../../assets/refs/dpst.png';
import fuseRef from '../../assets/refs/fuse.png';
import mcbMainRef from '../../assets/refs/mcb_main.png';
import oledRef from '../../assets/refs/oled.png';
import pcfRef from '../../assets/refs/pcf.png';
import pg9Ref from '../../assets/refs/pg9.png';
import plugRef from '../../assets/refs/plug.png';
import res2r2Ref from '../../assets/refs/res2r2.png';
import sctRef from '../../assets/refs/sct.png';
import trsRef from '../../assets/refs/trs.png';
import tvsRef from '../../assets/refs/tvs.png';
import wagoRef from '../../assets/refs/wago.png';
import dcjackRef from '../../assets/refs/dcjack.png';

export const PULSE_HARDWARE_IMAGES = {
  avidus: avidusImg,
  cr2032: cr2032Img,
  ipemPcb: ipemPcbImg,
  tx3w: tx3wImg,
  btn: btnRef,
  cap104: cap104Ref,
  capel: capelRef,
  dpst: dpstRef,
  fuse: fuseRef,
  mcbMain: mcbMainRef,
  oled: oledRef,
  pcf: pcfRef,
  pg9: pg9Ref,
  plug: plugRef,
  res2r2: res2r2Ref,
  sct: sctRef,
  trs: trsRef,
  tvs: tvsRef,
  wago: wagoRef,
  dcjack: dcjackRef,
} as const;

export const PULSE_DEF_PHOTO_MAP: Record<string, string> = {
  'pulse.wall_outlet': plugRef,
  'pulse.pg9_gland': pg9Ref,
  'pulse.main_switch': dpstRef,
  'pulse.fuse_hv': fuseRef,
  'pulse.wago_221_413': wagoRef,
  'pulse.tx_3w_ei': tx3wImg,
  'pulse.internal_outlet': dcjackRef,
  'pulse.avidus_ups': avidusImg,
  'pulse.fuse_bb1': fuseRef,
  'pulse.r_lim': res2r2Ref,
  'pulse.tvs_p6ke15a': tvsRef,
  'pulse.cap_c1': capelRef,
  'pulse.ipem_plus': ipemPcbImg,
  'pulse.sh1106_oled': oledRef,
  'pulse.pcf8574': pcfRef,
  'pulse.cap_ceramic_104': cap104Ref,
  'pulse.tactile_btn': btnRef,
  'pulse.utility_feeder': mcbMainRef,
  'pulse.mcb_breaker': mcbMainRef,
  'pulse.trs_jack_bank': trsRef,
  'pulse.ct_clamp': sctRef,
};
