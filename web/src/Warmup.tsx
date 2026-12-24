import { useEffect, useState } from "react";
import { Leaf, Lid } from "./art.js";
import { dishPicture } from "./dish-picture.js";

const NEEDED_MS = 1500;

/**
 * The first time a browser draws a new kind of thing, its graphics card has to prepare for
 * it, and that stopped the page for up to half a second in the middle of the first chat.
 * So one of each kind is drawn here, almost invisible, while the welcome page stands still.
 */
export function Warmup() {
  const [done, setDone] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setDone(true), NEEDED_MS);
    return () => clearTimeout(timer);
  }, []);
  if (done) return null;
  const picture = <img src={dishPicture("Veg Dum Biryani")} alt="" />;
  return (
    <div className="warmup" aria-hidden="true" inert>
      <Leaf />
      <div className="log">
        <div className="thali">
          <div className="steel" />
          <div className="served">{picture}<b>2</b></div>
          <div className="lid"><Lid /></div>
          <div className="ring"><svg viewBox="0 0 200 200"><circle cx="100" cy="100" r="95" fill="none" stroke="#d92b14" strokeWidth="7" strokeLinecap="round" pathLength="1" strokeDasharray=".4 1" /></svg></div>
          <div className="burst"><i /><i className="bit1" /></div>
        </div>
        <div className="card tone0"><div className="picture">{picture}</div><h3>Biryani</h3><button className="add">Add</button></div>
        <div className="receipt"><p>Total</p><button className="go">Yes</button></div>
        <p className="thinking"><span className="pan"><i /><i /><i /><b /></span></p>
        <ul className="steps"><li><svg className="tick" viewBox="0 0 28 28"><circle className="disc" cx="14" cy="14" r="13" /><path className="sign" d="M8 14.5l4.2 4.2L20.5 10" /></svg></li></ul>
      </div>
      <div className="flying"><div>{picture}</div></div>
    </div>
  );
}
