import re
old=open('/tmp/sa/PTSC_MC_Welding_Dashboard.html',encoding='utf-8').read()
head=old[:old.index('<style>')+len('<style>')]
i1=old.index('</style>'); i2=old.index('<script',i1)
mid=old[i1:i2]
tail_i=old.rindex('</script>')
tail=old[tail_i:]
# opening script tag
st=old[i2:old.index('>',i2)+1]
css=open('/tmp/sa/app.css',encoding='utf-8').read()
js=open('/tmp/sa/app.js',encoding='utf-8').read().replace('</script','<\\/script')
open('/tmp/sa/PTSC_MC_Welding_Dashboard.html','w',encoding='utf-8').write(head+css+mid+st+js+tail)
print(len(head), mid[:200], st, tail[:100])
