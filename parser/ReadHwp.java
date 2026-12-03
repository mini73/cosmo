import java.nio.charset.StandardCharsets;
import java.util.Base64;
import kr.dogfoot.hwplib.reader.HWPReader;
import kr.dogfoot.hwplib.object.bodytext.control.ControlTable;

public class ReadHwp {
    static void emit(String anchor, String text) {
        if (text != null && !text.isBlank())
            System.out.println(anchor+"\t"+Base64.getEncoder().encodeToString(text.getBytes(StandardCharsets.UTF_8)));
    }
    public static void main(String[] args) throws Exception {
        int s=0;
        for (var section : HWPReader.fromFile(args[0]).getBodyText().getSectionList()) {
            s++;
            for (int p=0; p<section.getParagraphCount(); p++) {
                var para=section.getParagraph(p);
                String anchor="section/"+s+"/paragraph/"+(p+1);
                emit(anchor,para.getNormalString());
                if (para.getControlList()==null) continue;
                int t=0;
                for (var ctl:para.getControlList()) if (ctl instanceof ControlTable table) {
                    t++;
                    int r=0;
                    for (var row:table.getRowList()) {
                        r++;
                        int c=0;
                        for (var cell:row.getCellList()) {
                            c++;
                            var list=cell.getParagraphList();
                            for (int i=0;i<list.getParagraphCount();i++)
                                emit(anchor+"/table/"+t+"/row/"+r+"/cell/"+c+"/paragraph/"+(i+1),
                                     list.getParagraph(i).getNormalString());
                        }
                    }
                }
            }
        }
    }
}
