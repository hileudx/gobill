import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const words=['','satu','dua','tiga','empat','lima','enam','tujuh','delapan','sembilan','sepuluh','sebelas'];
function terbilang(n:number):string {
  let v=Math.floor(Math.abs(n));
  if(v<12)return words[v];
  if(v<20)return `${terbilang(v-10)} belas`;
  if(v<100)return `${terbilang(Math.floor(v/10))} puluh${v%10?` ${terbilang(v%10)}`:''}`;
  if(v<200)return `seratus${v%100?` ${terbilang(v%100)}`:''}`;
  if(v<1000)return `${terbilang(Math.floor(v/100))} ratus${v%100?` ${terbilang(v%100)}`:''}`;
  if(v<2000)return `seribu${v%1000?` ${terbilang(v%1000)}`:''}`;
  if(v<1e6)return `${terbilang(Math.floor(v/1000))} ribu${v%1000?` ${terbilang(v%1000)}`:''}`;
  if(v<1e9)return `${terbilang(Math.floor(v/1e6))} juta${v%1e6?` ${terbilang(v%1e6)}`:''}`;
  return `${terbilang(Math.floor(v/1e9))} milyar${v%1e9?` ${terbilang(v%1e9)}`:''}`;
}
function esc(s:string){return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');}
function wrap(s:string,max=54){const result:string[]=[];let line='';for(const part of s.trim().split(/\s+/)){const next=line?line+' '+part:part;if(next.length>max&&line){result.push(line);line=part;}else line=next;}if(line)result.push(line);return result.length?result:['-'];}
function safeName(s:string){return s.replace(/[^A-Za-z0-9-]+/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'')||'x';}
export async function renderReceipt(data:{number:string;paidDate:string;customer:string;period:string;amount:number;admin:string}) {
  const amount=new Intl.NumberFormat('id-ID').format(Math.round(data.amount));
  const rows=[
    ['No. Kwitansi',data.number,true],['Tanggal',data.paidDate,false],['Diterima dari',data.customer,true],
    ['Periode',data.period,false],['Jumlah',`Rp ${amount}`,true],['Terbilang',`${terbilang(data.amount)} rupiah`,false],['Petugas',data.admin,false],
  ] as Array<[string,string,boolean]>;
  const expanded:Array<{label:string,value:string,bold:boolean}>=[];
  for(const [label,value,bold] of rows)wrap(value).forEach((line,i)=>expanded.push({label:i===0?label:'',value:line,bold}));
  const width=800, headerH=140, rowH=38, startY=210, endY=startY+expanded.length*rowH, height=endY+180;
  const text=expanded.map((r,i)=>`<text x="40" y="${startY+i*rowH}" class="label">${esc(r.label)}</text><text x="230" y="${startY+i*rowH}" class="${r.bold?'bold':''}">${esc(r.value)}</text>`).join('');
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="white"/><rect x="0" y="0" width="${width}" height="90" fill="#111"/><text x="400" y="143" text-anchor="middle" class="title">KWITANSI PEMBAYARAN</text><style>text{font-family:Arial,sans-serif;font-size:18px;fill:#111}.label{fill:#5a5a5a}.bold{font-weight:bold}.title{font-size:30px;font-weight:bold}</style>${text}<text x="60" y="${endY+55}">Penerima,</text><text x="60" y="${endY+130}">(${esc(data.admin)})</text><rect x="530" y="${endY-5}" width="220" height="80" fill="none" stroke="#c81e1e" stroke-width="3"/><rect x="535" y="${endY}" width="210" height="70" fill="none" stroke="#c81e1e" stroke-width="2"/><text x="640" y="${endY+48}" text-anchor="middle" style="font-size:30px;font-weight:bold;fill:#c81e1e">LUNAS</text></svg>`;
  const png=await sharp(Buffer.from(svg)).png().toBuffer();
  // Nama acak CSPRNG: nomor tagihan saja dapat ditebak, jadi tidak boleh
  // menjadi satu-satunya pembeda nama file kwitansi.
  const filename=`kwitansi-${safeName(data.number)}-${crypto.randomBytes(16).toString('hex')}.png`;
  const directory=path.resolve(process.env.GOBILL_DATA_DIR || path.join(process.cwd(),'data'),'uploads');
  await fs.mkdir(directory,{recursive:true});
  const fullPath=path.join(directory,filename);
  await fs.writeFile(fullPath,png,{mode:0o600});
  return {filename,fullPath,publicPath:`/assets/img/${filename}`};
}
