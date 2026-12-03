import kr.dogfoot.hwplib.reader.HWPReader;
import kr.dogfoot.hwplib.writer.HWPWriter;
import kr.dogfoot.hwpxlib.reader.HWPXReader;
import kr.dogfoot.hwpxlib.writer.HWPXWriter;
import kr.dogfoot.hwpxlib.object.content.section_xml.paragraph.T;

public class Probe {
    public static void main(String[] args) throws Exception {
        java.nio.file.Files.createDirectories(java.nio.file.Path.of("sample_hwp"));
        HWPWriter.toFile(kr.dogfoot.hwplib.tool.blankfilemaker.BlankFileMaker.make(), "sample_hwp/blank.hwp");
        sample.Inserting_Table.main(new String[0]);
        for (int i = 0; i < 3; i++) {
            String text = "합성 문단 GY-" + i;
            String path = "/results/synthetic-" + i;
            var hwp = HWPReader.fromFile("sample_hwp/result-inserting-table.hwp");
            hwp.getBodyText().getSectionList().get(0).getParagraph(0).getText().addString(text);
            HWPWriter.toFile(hwp, path + ".hwp");
            var read = HWPReader.fromFile(path + ".hwp");
            if (!read.getBodyText().getSectionList().get(0).getParagraph(0).getNormalString().contains(text))
                throw new AssertionError("HWP paragraph 1");
            boolean cellFound = false;
            for (var control : read.getBodyText().getSectionList().get(0).getParagraph(0).getControlList()) {
                if (control instanceof kr.dogfoot.hwplib.object.bodytext.control.ControlTable table)
                    cellFound = table.getRowList().get(1).getCellList().get(1).getParagraphList().getParagraph(0)
                        .getNormalString().contains("오른쪽 아래 셀");
            }
            if (!cellFound) throw new AssertionError("HWP cell B2");
            var hwpx = kr.dogfoot.hwpxlib.tool.blankfilemaker.BlankFileMaker.make();
            hwpx.sectionXMLFileList().get(0).getPara(0).getRun(0).addNewT().addText(text);
            var table = hwpx.sectionXMLFileList().get(0).getPara(0).getRun(0).addNewTable();
            table.rowCntAnd((short)2).colCntAnd((short)2);
            for (int r = 0; r < 2; r++) {
                var row = table.addNewTr();
                for (int c = 0; c < 2; c++) {
                    var cell = row.addNewTc();
                    cell.createSubList();
                    cell.subList().addNewPara().addNewRun().addNewT().addText(text + r + c);
                }
            }
            HWPXWriter.toFilepath(hwpx, path + ".hwpx");
            var run = HWPXReader.fromFilepath(path + ".hwpx").sectionXMLFileList().get(0).getPara(0).getRun(0);
            boolean found = false;
            for (var item : run.runItems())
                if (item instanceof T t && text.equals(t.onlyText())) found = true;
            var recovered = (kr.dogfoot.hwpxlib.object.content.section_xml.paragraph.object.Table)
                run.getRunItem(run.countOfRunItem()-1);
            var cellText = (T) recovered.getTr(1).getTc(1).subList().getPara(0).getRun(0).getRunItem(0);
            if (!(text+"11").equals(cellText.onlyText())) throw new AssertionError("HWPX cell B2");
            if (!found) throw new AssertionError("HWPX paragraph 1");
        }
        System.out.println("HWP and HWPX: 3 authored paragraphs each and table B2 recovered");
    }
}
