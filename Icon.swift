import AppKit
import Foundation

let space = CGColorSpaceCreateDeviceRGB()
var chunks = Data()
func be(_ value:Int) -> Data {
    var n = UInt32(value).bigEndian
    return Data(bytes:&n, count:4)
}
for (size, tag) in [(128,"ic07"),(256,"ic08"),(512,"ic09"),(1024,"ic10")] {
    let g = CGContext(data:nil, width:size, height:size, bitsPerComponent:8, bytesPerRow:size*4, space:space, bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
    let scale = CGFloat(size)/100
    g.scaleBy(x:scale, y:scale)
    func block(_ x:CGFloat,_ y:CGFloat,_ w:CGFloat,_ h:CGFloat,_ r:CGFloat,_ color:CGColor) {
        g.setFillColor(color)
        g.addPath(CGPath(roundedRect:CGRect(x:x,y:y,width:w,height:h),cornerWidth:r,cornerHeight:r,transform:nil))
        g.fillPath()
    }
    let green = CGColor(red:0.39,green:0.78,blue:0.64,alpha:1)
    let black = CGColor(red:0.08,green:0.13,blue:0.12,alpha:1)
    let white = CGColor(red:0.98,green:0.98,blue:0.94,alpha:1)
    block(7,7,86,86,20,black)
    block(21,24,56,43,5,green)
    block(27,24,52,51,4,white)
    block(35,60,36,6,1,black)
    block(35,34,14,19,1,green)
    for row in [34,42,50] { block(54,CGFloat(row),17,3,1,black) }
    let data = NSBitmapImageRep(cgImage:g.makeImage()!).representation(using:.png,properties:[:])!
    chunks += Data(tag.utf8) + be(data.count+8) + data
}
try (Data("icns".utf8) + be(chunks.count+8) + chunks).write(to:URL(fileURLWithPath:CommandLine.arguments[1]))
