import{B as e,I as t,S as n,V as r,a,i}from"./index-C11AjZI-.js";var o=class{parse(o){let s=``,c=0,l=0,u=0,d=new r,f=new i,p=new r,m=new e,h=[];return o.traverse(function(e){e.isMesh===!0&&function(e){let t=0,r=0,a=0,i=e.geometry,o=new n,f=i.getAttribute(`position`),g=i.getAttribute(`normal`),_=i.getAttribute(`uv`),v=i.getIndex();if(s+=`o `+e.name+`
`,e.material&&e.material.name&&(s+=`usemtl `+e.material.name+`
`),f!==void 0)for(let n=0,r=f.count;n<r;n++,t++)d.fromBufferAttribute(f,n),d.applyMatrix4(e.matrixWorld),s+=`v `+d.x+` `+d.y+` `+d.z+`
`;if(_!==void 0)for(let e=0,t=_.count;e<t;e++,a++)m.fromBufferAttribute(_,e),s+=`vt `+m.x+` `+m.y+`
`;if(g!==void 0){o.getNormalMatrix(e.matrixWorld);for(let e=0,t=g.count;e<t;e++,r++)p.fromBufferAttribute(g,e),p.applyMatrix3(o).normalize(),s+=`vn `+p.x+` `+p.y+` `+p.z+`
`}if(v!==null)for(let e=0,t=v.count;e<t;e+=3){for(let t=0;t<3;t++){let n=v.getX(e+t)+1;h[t]=c+n+(g||_?`/`+(_?l+n:``)+(g?`/`+(u+n):``):``)}s+=`f `+h.join(` `)+`
`}else for(let e=0,t=f.count;e<t;e+=3){for(let t=0;t<3;t++){let n=e+t+1;h[t]=c+n+(g||_?`/`+(_?l+n:``)+(g?`/`+(u+n):``):``)}s+=`f `+h.join(` `)+`
`}c+=t,l+=a,u+=r}(e),e.isLine===!0&&function(e){let t=0,n=e.geometry,r=e.type,a=n.getAttribute(`position`);if(s+=`o `+e.name+`
`,a!==void 0)for(let n=0,r=a.count;n<r;n++,t++)d.fromBufferAttribute(a,n),d.applyMatrix4(e.matrixWorld),s+=`v `+d.x+` `+d.y+` `+d.z+`
`;if(r===`Line`){s+=`l `;for(let e=1,t=a.count;e<=t;e++)s+=c+e+` `;s+=`
`}if(r===`LineSegments`)for(let e=1,t=e+1,n=a.count;e<n;e+=2,t=e+1)s+=`l `+(c+e)+` `+(c+t)+`
`;c+=t}(e),e.isPoints===!0&&function(e){let n=0,r=e.geometry,i=r.getAttribute(`position`),o=r.getAttribute(`color`);if(s+=`o `+e.name+`
`,i!==void 0){for(let r=0,c=i.count;r<c;r++,n++)d.fromBufferAttribute(i,r),d.applyMatrix4(e.matrixWorld),s+=`v `+d.x+` `+d.y+` `+d.z,o!==void 0&&(f.fromBufferAttribute(o,r),a.fromWorkingColorSpace(f,t),s+=` `+f.r+` `+f.g+` `+f.b),s+=`
`;s+=`p `;for(let e=1,t=i.count;e<=t;e++)s+=c+e+` `;s+=`
`}c+=n}(e)}),s}};export{o as OBJExporter};