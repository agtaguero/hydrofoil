/* Bundled Three.js
The MIT License

Copyright © 2010-2023 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
*/
// Passive measurement only: no extra callback loop and no input to a model clock.
(() => {
'use strict';
const ring=new Float64Array(180);
let pos=0,n=0,prev=null,name=null;
function reset(){prev=null;n=0;pos=0;name=null}
function tick(now,label){
 if(!Number.isFinite(now))return;
 if(label!==name||prev!=null&&now<=prev)reset();
 if(prev!==null){
  ring[pos]=(now-prev);pos=(pos+1)%ring.length;if(n<ring.length)n++;
 }
 name=label;prev=now;
}
function pause(){prev=null}
function read(){
 if(!n)return null;
 const a=Array.from(ring.slice(0,n)).sort((x,y)=>x-y);
 return {name,n,median:a[Math.ceil(n*.5)-1],p95:a[Math.ceil(n*.95)-1],above50:a.filter(x=>x>50).length};
}
globalThis.FoilPulse=Object.freeze({tick,pause,read,reset});
})();
