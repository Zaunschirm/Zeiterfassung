import React,{useEffect,useRef,useState} from "react";
import jsQR from "jsqr";
export default function WarehouseCamera({onCode,onClose}){
 const video=useRef(null),callback=useRef(onCode),[status,setStatus]=useState("Kamera wird geöffnet …");
 callback.current=onCode;
 useEffect(()=>{
  let stopped=false,stream,timer,processing=false;const seen=new Set(),canvas=document.createElement("canvas");
  async function start(){
   try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error("Kamera nicht verfügbar");
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});
    if(stopped){stream.getTracks().forEach(t=>t.stop());return}
    const v=video.current;v.srcObject=stream;await v.play();
    const ctx=canvas.getContext("2d",{willReadFrequently:true});setStatus("QR-Code vor Kamera halten.");
    const tick=()=>{if(stopped)return;if(v.readyState>=2&&v.videoWidth&&v.videoHeight){
      const scale=Math.min(1,900/v.videoWidth);canvas.width=Math.round(v.videoWidth*scale);canvas.height=Math.round(v.videoHeight*scale);ctx.drawImage(v,0,0,canvas.width,canvas.height);const data=ctx.getImageData(0,0,canvas.width,canvas.height);const qr=jsQR(data.data,data.width,data.height,{inversionAttempts:"attemptBoth"});
      if(qr&&!processing&&!seen.has(qr.data)){seen.add(qr.data);processing=true;Promise.resolve(callback.current(qr.data)).then(msg=>{if(!stopped)setStatus(msg||"QR-Code vorgeschlagen; Menge und Kostenstelle kontrollieren.")}).catch(()=>{if(!stopped)setStatus("Keine Verbindung. Scanner schließen und erneut versuchen.")}).finally(()=>{processing=false})}
    }timer=setTimeout(tick,250)};tick();
   }catch{if(!stopped)setStatus("Kamera nicht verfügbar oder verweigert. Schließen und Artikelnummer eingeben.")}
  }
  start();return()=>{stopped=true;clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop())};
 },[]);
 return <div className="wh-camera"><video ref={video} muted playsInline autoPlay aria-label="QR-Kameravorschau"/><p role="status">{status}</p><small>Ein QR-Code wird nur einmal je Scan-Durchgang erkannt. Keine automatische Buchung.</small><button type="button" onClick={onClose}>Scanner schließen</button></div>
}
