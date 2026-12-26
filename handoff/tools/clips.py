# Source, first and last time in seconds (end exclusive), fixed crop in source pixels, phase
# Crop is optional and used only in the secondary run.
tests = {
 'A0':('aish',77,85,(72,0,200),'absent'),
 'A1':('aish',142,175,(60,0,232),'placing'),
 'A2':('aish',176,184,(60,0,224),'back'),
 'A3':('aish',184.5,188,(55,0,200),'worn'),
 'B0':('cafe',18,32,(240,0,360),'absent'),
 'B1':('cafe',164,171.5,(180,0,480),'placing'),
 'B2':('cafe',172,181,(180,0,480),'back'),
 'B3':('cafe',182,200,(210,0,414),'worn'),
 'C0':('italy',1,25,(20,0,228),'absent'),
 'C1':('italy',94,106.5,(0,0,240),'placing'),
 'C2':('italy',106.5,115.5,(0,0,202),'worn'),
 'D0':('hida',76,89,(154,0,162),'absent'),
 'D1':('hida',137,150,(72,0,180),'placing'),
 'D2':('hida',155.5,161,(80,0,160),'worn'),
 'D3':('hida',162,164.5,(112,0,194),'worn'),
 'D4':('hida',167,168,(60,0,212),'worn'),
 'E0':('festival',42,49,(100,0,320),'absent'),
 'E1':('festival',61.5,64.5,(165,0,366),'worn'),
}
offsets={'elka':472}
tests.update({
 'F0':('elka',473,489,(140,0,468),'absent'),
 'F1':('elka',489,512,(140,0,468),'placing'),
 'F2':('elka',512,527,(140,0,468),'worn'),
})
