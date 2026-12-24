import{C as e,H as t,L as n,V as r,a,o}from"./viewer.js";var i=class{parse(i){let s=``,c=0,l=0,u=0,d=new t,f=new a,p=new t,m=new r,h=[];return i.traverse(function(t){t.isMesh===!0&&function(t){let n=0,r=0,a=0,o=t.geometry,i=new e,f=o.getAttribute(`position`),g=o.getAttribute(`normal`),_=o.getAttribute(`uv`),v=o.getIndex();if(s+=`o `+t.name+`
`,t.material&&t.material.name&&(s+=`usemtl `+t.material.name+`
`),f!==void 0)for(let e=0,r=f.count;e<r;e++,n++)d.fromBufferAttribute(f,e),d.applyMatrix4(t.matrixWorld),s+=`v `+d.x+` `+d.y+` `+d.z+`
`;if(_!==void 0)for(let e=0,t=_.count;e<t;e++,a++)m.fromBufferAttribute(_,e),s+=`vt `+m.x+` `+m.y+`
`;if(g!==void 0){i.getNormalMatrix(t.matrixWorld);for(let e=0,t=g.count;e<t;e++,r++)p.fromBufferAttribute(g,e),p.applyMatrix3(i).normalize(),s+=`vn `+p.x+` `+p.y+` `+p.z+`
`}if(v!==null)for(let e=0,t=v.count;e<t;e+=3){for(let t=0;t<3;t++){let n=v.getX(e+t)+1;h[t]=c+n+(g||_?`/`+(_?l+n:``)+(g?`/`+(u+n):``):``)}s+=`f `+h.join(` `)+`
`}else for(let e=0,t=f.count;e<t;e+=3){for(let t=0;t<3;t++){let n=e+t+1;h[t]=c+n+(g||_?`/`+(_?l+n:``)+(g?`/`+(u+n):``):``)}s+=`f `+h.join(` `)+`
`}c+=n,l+=a,u+=r}(t),t.isLine===!0&&function(e){let t=0,n=e.geometry,r=e.type,a=n.getAttribute(`position`);if(s+=`o `+e.name+`
`,a!==void 0)for(let n=0,r=a.count;n<r;n++,t++)d.fromBufferAttribute(a,n),d.applyMatrix4(e.matrixWorld),s+=`v `+d.x+` `+d.y+` `+d.z+`
`;if(r===`Line`){s+=`l `;for(let e=1,t=a.count;e<=t;e++)s+=c+e+` `;s+=`
`}if(r===`LineSegments`)for(let e=1,t=e+1,n=a.count;e<n;e+=2,t=e+1)s+=`l `+(c+e)+` `+(c+t)+`
`;c+=t}(t),t.isPoints===!0&&function(e){let t=0,r=e.geometry,a=r.getAttribute(`position`),i=r.getAttribute(`color`);if(s+=`o `+e.name+`
`,a!==void 0){for(let r=0,c=a.count;r<c;r++,t++)d.fromBufferAttribute(a,r),d.applyMatrix4(e.matrixWorld),s+=`v `+d.x+` `+d.y+` `+d.z,i!==void 0&&(f.fromBufferAttribute(i,r),o.fromWorkingColorSpace(f,n),s+=` `+f.r+` `+f.g+` `+f.b),s+=`
`;s+=`p `;for(let e=1,t=a.count;e<=t;e++)s+=c+e+` `;s+=`
`}c+=t}(t)}),s}};export{i as OBJExporter};