// Synthetic Outlook compound file; cfb is only used to author this test fixture.
const CFB=require("cfb"),fs=require("node:fs");
const file=CFB.utils.cfb_new();
const streams=(folder,props,header)=>{
  const rows=[];
  for(const [tag,data] of Object.entries(props)){
    const buf=Buffer.isBuffer(data)?data:Buffer.from(data,"utf16le");
    CFB.utils.cfb_add(file,folder+"__substg1.0_"+tag,buf);
    const row=Buffer.alloc(16);row.writeUInt32LE(parseInt(tag,16));row.writeUInt32LE(6,4);
    row.writeUInt32LE(buf.length+(tag.endsWith("001F")?2:0),8);rows.push(row);
  }
  CFB.utils.cfb_add(file,folder+"__properties_version1.0",Buffer.concat([header,...rows]));
};
const head=Buffer.alloc(32);head.writeUInt32LE(1,12);head.writeUInt32LE(1,20);
streams("",{"001A001F":"IPM.Note","0037001F":"합성 메일","1000001F":"합성 MSG 본문"},head);
streams("__attach_version1.0_#00000000/",{"3707001F":"fixture.txt","37010102":Buffer.from("MSG attachment")},Buffer.alloc(8));
fs.writeFileSync("runtime/g5-test.msg",CFB.write(file,{type:"buffer"}));
