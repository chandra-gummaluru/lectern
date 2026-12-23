% ============================================================================
%  course.cls  (v2.1)
%  Document class for handouts, assignments, quizzes and exams.
%
%  Class options:
%    solutions  -- print solutions (answer key)
%    marking    -- print solutions and rubric comments (marking guide)
%  e.g. \documentclass[solutions]{course}. The Exam Builder's -key and -guide
%  files pass these options, so the student copy, answer key and marking
%  guide all compile from one source.
%
%  Changes from v2.0:
%    * solution: hidden text is now really hidden when solutions are off
%      (v2.0 still printed the answer, just without the frame).
%    * solutions / marking class options, and a marking environment.
%    * \StudentInfo: the cover's student-info rows can be redefined.
%    * \DigitBubbles, \answerspace, \answerbox, \correctchoice, \TrueFalse.
%    * \RoughWorkPage and \EndOfExam (were in each exam's .tex).
%    * Compact points table by default (was overridden in each exam).
%    * \SetScanMargin for scanned exams; \showpagenumbers switch;
%      \ExamDate and \Version metadata.
%    * Answer key / marking guide titles and hiding student info on them
%      happen here, not in each exam's .tex.
%  Changes in v2.2:
%    * subparts / \subpart[n] for (i), (ii) inside a part; \partpoints{n}.
%    * Answer components that show their answer only in the key:
%      \ansblank, \ansbox, \ansnum, \ansfrac, \anscells.
%    * \correctcheckbox for multiple-select questions; choice layouts.
%  Changes in v2.3:
%    * \showscorerowfalse leaves the blank Score row out of the points table.
%  Changes in v2.4:
%    * Student boxes are all one size (\StudentBoxSize, a sixteenth of the
%      text width by default) instead of stretching to fill the line.
%  Changes in v2.5:
%    * Two fields side by side are one box apart, so their boxes line up
%      with the rows above and below.
%  Changes in v2.6:
%    * Marking from scans: \ScanCode{...} puts corner squares and a QR page
%      code on every page of the student copy, and \ScanID{...} tags the
%      next bubble, box, row of cells or answer space so the grader can
%      find it (see SCANNING below).
%  Changes in v2.7:
%    * No paragraph indent; the paragraphs environment puts a blank line
%      between its paragraphs (\ParagraphSkip).
%    * checklist: a list with a box to tick for each item (what to submit).
%  Changes in v2.8:
%    * callout: a black-and-white box with a small icon and a title, e.g.
%      \begin{callout}[warning]{What's marked} ... \end{callout}
%      (icons: info, note, tip, warning, alert, task, question, none).
%    * Spacing for \subsubsection; the warning and note icons are shared
%      with callout.
%  Changes in v2.9:
%    * \hl{text}: a yellow highlight, the box Beamer+ highlights with.
%  Changes in v2.10:
%    * \anscells: an item written \given{...} is printed in every copy
%      (a row of cells can come partly filled in); items can be any text,
%      in braces: \anscells[7mm]{{1},{\given{0}},{$x$}}.
%    * Tables: \rowheight{8mm} at the start of a row makes it that tall,
%      its text centred; \anscell{w}{h}{answer} is a table cell to fill in
%      (empty in the student copy, the answer in the key, tagged for scans).
%  Changes in v2.11:
%    * \captionof{figure}{...} works without the caption package, for a
%      figure kept where it is (not floated), its caption under it.
%  Changes in v2.12:
%    * subfigure, as the subcaption package has it (used when it's loaded):
%      \begin{subfigure}[t]{0.48\linewidth} ... \caption{...} \end{subfigure},
%      its caption "(a) ...". Outside a float, \captionsetup{type=figure}
%      first (as with subcaption), then \caption: \captionsetup is the caption
%      package's; without it, only type= is understood.
%  Changes in v2.13:
%    - Before the points table can be filled in (the first run), a table of the
%      same height stands in for it, so the pages break as they will in the end.
%  Changes in v2.14:
%    * \PageMargins{top}{right}{bottom}{left} sets the page's margins, from
%      its edges to the text (the header and footer are inside them). The
%      cover follows them, starting half an inch higher, as before.
% ============================================================================

\NeedsTeXFormat{LaTeX2e}
\ProvidesClass{course}[2026/12/23 v2.14 course handout/assignment/exam/quiz class]

% ---- switches (defined first so the class options can set them) ------------
\newif\ifshowstudentinfo
\newif\ifshowpointstable
\newif\ifshowsolutions
\newif\ifshowmarking
\newif\ifshowaidsallowed
\newif\ifshowcoverinstructions
\newif\ifshowgoodluck
\newif\ifshowscorerow
\newif\ifshowpagenumbers
\showpagenumberstrue
\showscorerowtrue

\DeclareOption{solutions}{\showsolutionstrue}
\DeclareOption{marking}{\showsolutionstrue\showmarkingtrue}
\DeclareOption*{\PassOptionsToClass{\CurrentOption}{article}}
\ProcessOptions\relax
\LoadClass[11pt]{article}

% ---- required packages ------------------------------------------------------
\RequirePackage[margin=1in, top=1.75in, headsep=3mm, footskip=0.5in]{geometry}
\RequirePackage{fancyhdr}
\setlength{\headheight}{15pt}
\RequirePackage{lastpage}
\RequirePackage{tikz}
\usetikzlibrary{positioning}
\RequirePackage{enumitem}
\RequirePackage{titlesec}
\RequirePackage{xcolor}
\RequirePackage{amsmath, amssymb}
\RequirePackage{etoolbox}
\RequirePackage{ifthen}
\RequirePackage{environ}
\RequirePackage{comment}
\RequirePackage{totcount}
\RequirePackage{array}
\RequirePackage{booktabs}
\RequirePackage{longtable}
\RequirePackage{varwidth}
\RequirePackage{graphicx}
\RequirePackage{pdfrender}

% ============================================================================
%  SCANNING -- for marking the student copy from scans.
%  \ScanCode{csc258-f26-midterm-A} in the preamble turns it on for the
%  student copy (the answer key and marking guide get none of it):
%    * a black square near each corner of every page, to straighten a scan;
%    * a QR code at the top left holding LECTERN|<code>|<page>, so pages can
%      be scanned in any order and versions don't get mixed up;
%    * an invisible tag on each answer piece that follows \ScanID{<id>}
%      (bubbles, check boxes, true/false, blanks, boxes, number boxes,
%      fractions, rows of cells, answer spaces). The tag is text in the PDF,
%      "LT:<id>:<width>:<height>" (pt) starting at the piece's lower left,
%      which the grader reads from the PDF you print. Nothing is printed.
%  Keep the corners and the top 2.5cm of each page clear: the squares sit
%  8mm from each edge and are 7mm wide; the QR code is 15mm.
% ============================================================================
\newif\ifCT@scanning
\newcommand{\CT@scancode}{}
\newcommand{\ScanCode}[1]{%
  \RequirePackage{qrcode}%
  \renewcommand{\CT@scancode}{#1}%
  \AtBeginDocument{\ifshowsolutions\else\CT@scanningtrue\fi}%
}
\newcommand{\CT@ScanMarks}{%
  \begin{tikzpicture}[overlay]
    \fill (8mm,-8mm) rectangle ++(7mm,-7mm);
    \fill (\paperwidth-8mm,-8mm) rectangle ++(-7mm,-7mm);
    \fill (8mm,-\paperheight+8mm) rectangle ++(7mm,7mm);
    \fill (\paperwidth-8mm,-\paperheight+8mm) rectangle ++(-7mm,7mm);
    \node[anchor=north west, inner sep=0pt] at (19mm,-8mm)
      {\qrcode[height=15mm]{LECTERN|\CT@scancode|\thepage}};
    \node[anchor=north west, inner sep=0pt, font=\tiny\ttfamily] at (36mm,-8mm)
      {\CT@scancode\ p.\thepage};
  \end{tikzpicture}%
}
\AddToHook{shipout/background}{\ifCT@scanning\put(0,0){\CT@ScanMarks}\fi}

% \ScanID{id} names the next answer piece; the piece uses it up.
\gdef\CT@nextid{}
\newcommand{\ScanID}[1]{\gdef\CT@nextid{#1}}
\newcommand{\CT@doneid}{\gdef\CT@nextid{}}
\newcommand{\CT@ifid}[1]{\ifCT@scanning\ifx\CT@nextid\@empty\else#1\fi\fi}
% The tag itself: invisible text of no size, id + suffix, width, height.
\newcommand{\CT@tagtext}[3]{%
  \smash{\rlap{\textpdfrender{TextRenderingMode=Invisible}{\tiny\ttfamily
    LT:\CT@nextid#1:\strip@pt\dimexpr#2\relax:\strip@pt\dimexpr#3\relax}}}}
% In a line: a piece #2 wide and #3 high whose lower left is #4 below here.
\newcommand{\CT@htag}[4]{\CT@ifid{\rlap{\raisebox{#4}{\CT@tagtext{#1}{#2}{#3}}}}}
% In a tikzpicture: a piece whose lower left is at (#2,#3), #4 by #5.
\newcommand{\CT@ptag}[5]{\CT@ifid{\pgftext[left,base,at={\pgfpoint{#2}{#3}}]{\CT@tagtext{#1}{#4}{#5}}}}
% A box of material, tagged with its own size.
\newsavebox{\CT@sbox}
\newcommand{\CT@boxed}[2]{%
  \sbox{\CT@sbox}{#2}%
  \CT@htag{#1}{\wd\CT@sbox}{\ht\CT@sbox+\dp\CT@sbox}{-\dp\CT@sbox}%
  \usebox{\CT@sbox}%
}

% ============================================================================
%  COURSE INFO -- defaults. Override in your .tex with \renewcommand{...}{...}
% ============================================================================
\newcommand{\University}{University Name}
\newcommand{\Department}{Department Name}
\newcommand{\CourseCode}{CSC000}
\newcommand{\CourseName}{Course Name}
\newcommand{\Term}{Term Year}
\newcommand{\Instructors}{Instructor Name}
\newcommand{\DocTitle}{Document Title}

% Optional metadata rows -- leave empty (the default) to hide them.
\newcommand{\ExamDate}{}
\newcommand{\Duration}{}
\newcommand{\Due}{}
\newcommand{\Weight}{}
\newcommand{\Version}{}

% Optional itemized lists for the cover page, e.g.
%   \renewcommand{\AidsAllowedList}{\item Non-programmable calculator}
\newcommand{\AidsAllowedList}{\item None}
\newcommand{\CoverInstructionsList}{%
  \item Do not begin until instructed to do so.
  \item Read each question carefully.
  \item Show your work where instructed; partial credit requires visible reasoning.
}

% Student-info rows on the cover (shown with \showstudentinfotrue).
% Redefine to change the fields, using \InfoBoxRow, \InfoBoxRowPair,
% \InfoLineRow or \DigitBubbles.
\newcommand{\StudentInfo}{%
  \InfoBoxRow{Last Name}{16}
  \InfoBoxRow{First Name}{16}
  \InfoBoxRowPair{UTORId (e.g. \texttt{gummalur})}{8}{Student \#}{10}
}

% ---- paragraphs ---------------------------------------------------------------
% No indent: paragraphs are set apart by space instead. Inside
% \begin{paragraphs} ... \end{paragraphs} there's a blank line (\ParagraphSkip)
% between paragraphs, wherever it is (in a question, a part, a solution).
% Text is justified, as LaTeX does by default.
\setlength{\parindent}{0pt}
\newcommand{\ParagraphSkip}{\baselineskip}
% (It starts the first paragraph with the spacing before it, then sets the skip for the rest.)
\newenvironment{paragraphs}{\ifvmode\leavevmode\fi\setlength{\parskip}{\ParagraphSkip}\setlength{\parindent}{0pt}\ignorespaces}{}

% ---- checklist: \begin{checklist} \item Your report as a PDF \end{checklist} --
\newenvironment{checklist}{%
  \begin{itemize}[leftmargin=2em, label={$\square$}, itemsep=3pt, topsep=4pt]%
}{%
  \end{itemize}%
}

% ---- highlight: \hl{text}, the yellow box Beamer+ highlights with -----------
% The box reaches 2pt past the text on each side and kerns back as much, so the
% text around it stays where it was. Like any box, it doesn't break across lines.
\definecolor{hl}{RGB}{248,196,69}
\newcommand{\hl}[1]{\leavevmode{\setlength{\fboxsep}{2pt}\kern-2pt\colorbox{hl}{#1}\kern-2pt}}

% ---- dotted-leader helper, e.g. "Duration:\cdotfill 90 minutes" -----------
% ("@" is a letter throughout a .cls file, so no \makeatletter is needed.)
\newcommand\cdotfill{%
  \leavevmode\cleaders\hb@xt@.44em{\hss.\hss}\hfill\kern\z@
}

% ---- blank space at the top of every page, for scanner codes ---------------
% Use in the preamble, e.g. \SetScanMargin{1.5cm}.
\newlength{\CT@scan}
% The margins: \PageMargins{4.4cm}{2.5cm}{2.5cm}{2.5cm} is top, right, bottom,
% left. Use in the preamble.
\newlength{\CT@mt}\setlength{\CT@mt}{1.75in}
\newlength{\CT@mr}\setlength{\CT@mr}{1in}
\newlength{\CT@mb}\setlength{\CT@mb}{1in}
\newlength{\CT@ml}\setlength{\CT@ml}{1in}
\newcommand{\PageMargins}[4]{%
  \setlength{\CT@mt}{#1}\setlength{\CT@mr}{#2}\setlength{\CT@mb}{#3}\setlength{\CT@ml}{#4}%
  \geometry{top=\dimexpr\CT@mt+\CT@scan\relax, right=\CT@mr, bottom=\CT@mb, left=\CT@ml}%
  \AtBeginDocument{\setlength{\headwidth}{\textwidth}}% (the header and footer: as wide as the text)
}
\newcommand{\SetScanMargin}[1]{%
  \setlength{\CT@scan}{#1}%
  \geometry{top=\dimexpr\CT@mt+#1\relax}%
}

% ============================================================================
%  SOLUTIONS AND MARKING
%  solution: shown only with solutions on. Built on the comment package,
%  which reads the body line by line, so \begin{lstlisting} works inside and
%  nothing leaks into the student copy. Keep \begin{solution} and
%  \end{solution} on lines of their own.
%  marking: rubric comments, shown only with marking on, e.g.
%    \begin{marking}{Start at full}
%      \rubric{-1}{Missed the carry into bit 4}
%    \end{marking}
% ============================================================================
\definecolor{solutionrule}{gray}{0.7}
\newcommand{\CT@SolutionRule}{\noindent\textcolor{solutionrule}{\rule{\linewidth}{0.8pt}}\par}
\AtBeginDocument{%
  \ifshowsolutions
    \specialcomment{solution}{%
      \par\addvspace{12pt}\CT@SolutionRule\nobreak
      \addvspace{4pt}%
      \noindent\textbf{Solution.}\par\nobreak\smallskip
      \begin{quote}%
    }{%
      \end{quote}%
      \nobreak\addvspace{4pt}\CT@SolutionRule
      \addvspace{12pt}%
    }%
  \else
    \excludecomment{solution}%
  \fi
}
\newcommand{\ansnt}[1]{\ifshowsolutions #1\else\phantom{#1}\fi}

\NewEnviron{marking}[1]{%
  \ifshowmarking
    \par\addvspace{6pt}%
    {\small\noindent\textbf{Marking.} #1\par\nobreak
     \BODY\par}%
    \addvspace{6pt}%
  \fi
}
\newcommand{\rubric}[2]{\par\noindent\makebox[3.2em][r]{$#1$}\quad #2}

% Answer space: blank space in the student copy, nothing in the key.
\newcommand{\answerspace}[1]{%
  \ifshowsolutions\else
    \par
    \CT@ifid{\nointerlineskip\noindent\CT@htag{}{\linewidth}{#1}{-#1}\par\nointerlineskip}%
    \vspace{#1}%
  \fi\CT@doneid}

% ============================================================================
%  STYLE -- black & white, simple.
% ============================================================================
\titleformat{\section}
  {\normalfont\Large\bfseries}{\thesection}{0.75em}{}[{\titlerule[0.8pt]}]
\titleformat{\subsection}
  {\normalfont\large\bfseries}{\thesubsection}{0.75em}{}
\titleformat{\subsubsection}
  {\normalfont\normalsize\bfseries\itshape}{\thesubsubsection}{0.75em}{}
\titlespacing*{\section}{0pt}{14pt}{6pt}
\titlespacing*{\subsection}{0pt}{10pt}{4pt}
\titlespacing*{\subsubsection}{0pt}{8pt}{3pt}

% ---- Header / footer ---------------------------------------------------------
\pagestyle{fancy}
\fancyhf{}
\renewcommand{\headrulewidth}{0.6pt}
\renewcommand{\footrulewidth}{0.4pt}
\lhead{\CourseCode}
\chead{\DocTitle}
\rhead{\Term}
\lfoot{\CourseCode\ -- \Term\ifdefempty{\Version}{}{\ -- Version \Version}}
\cfoot{}
\rfoot{\ifshowpagenumbers Page \thepage\ of \pageref{LastPage}\fi}

\fancypagestyle{plain}{%
  \fancyhf{}
  \renewcommand{\headrulewidth}{0pt}
  \renewcommand{\footrulewidth}{0pt}
}

% Answer key and marking guide: say so in the title, and leave out the
% student-info boxes.
\AtBeginDocument{%
  \ifshowmarking
    \appto\DocTitle{ --- Marking Guide}\showstudentinfofalse
  \else\ifshowsolutions
    \appto\DocTitle{ --- Solutions}\showstudentinfofalse
  \fi\fi
}

% ============================================================================
%  STUDENT-INFO BOXES AND COVER PAGE
% ============================================================================

% Every student box is the same size, \StudentBoxSize: a sixteenth of the
% text width unless you set it, e.g. \setlength{\StudentBoxSize}{9mm}.
% A row with more boxes than fit on the line shrinks to fit.
\newlength{\StudentBoxSize}
\AtBeginDocument{\ifdim\StudentBoxSize=0pt \setlength{\StudentBoxSize}{\dimexpr\textwidth/16\relax}\fi}

% A row of n square boxes.
% With scanning on, each box is tagged cover:f<k>:c<i> (k counts the rows
% from 0, a pair's left one first; i counts its boxes from 0).
\newcount\CT@fieldno
\newcommand{\CharBoxes}[1]{%
  \pgfmathsetlengthmacro{\CT@boxlen}{min(\StudentBoxSize, \linewidth/#1)}%
  \begin{tikzpicture}[baseline=-0.5ex, x=\CT@boxlen, y=\CT@boxlen]
    \foreach \i in {0,...,\numexpr#1-1\relax} {
      \draw[black, line width=0.7pt] (\i,0) rectangle ++(1,1);
      \ifCT@scanning\gdef\CT@nextid{cover:f\the\CT@fieldno}\CT@ptag{:c\i}{\i*\CT@boxlen}{0pt}{\CT@boxlen}{\CT@boxlen}\fi
    }
  \end{tikzpicture}%
  \global\advance\CT@fieldno 1\relax\CT@doneid
}

\newcommand{\InfoBoxRow}[2]{%
  \noindent{\small\bfseries #1}\\[2pt]
  \noindent\CharBoxes{#2}\\[6pt]%
}

% Two box rows side by side, one box apart, so their boxes line up with the
% rows above and below (same box size as every other row).
\newcommand{\InfoBoxRowPair}[4]{%
  \pgfmathsetlengthmacro{\CT@pairbox}{min(\StudentBoxSize, \linewidth/(#2+#4+1))}%
  \pgfmathsetlengthmacro{\CT@pairgap}{\CT@pairbox}%
  \pgfmathsetlengthmacro{\CT@pairwa}{\CT@pairbox*#2}%
  \pgfmathsetlengthmacro{\CT@pairwb}{\CT@pairbox*#4}%
  \noindent
  \begin{minipage}[t]{\CT@pairwa}
    {\small\bfseries #1}\\[2pt]
    \CharBoxes{#2}%
  \end{minipage}%
  \hspace{\CT@pairgap}%
  \begin{minipage}[t]{\CT@pairwb}
    {\small\bfseries #3}\\[2pt]
    \CharBoxes{#4}%
  \end{minipage}\\[6pt]%
}

% A label and a line to write on, e.g. \InfoLineRow{Signature}{8cm}.
\newcommand{\InfoLineRow}[2]{%
  \noindent{\small\bfseries #1}\\[14pt]
  \noindent\rule{#2}{0.5pt}\\[8pt]%
}

% A box per digit with a column of 0-9 bubbles under it, for scanned exams.
\newcommand{\DigitBubbles}[2]{%
  \noindent{\small\bfseries #1}\\[2pt]
  \noindent\begin{tikzpicture}[x=7mm, y=-4.6mm]
    \foreach \i in {0,...,\numexpr#2-1\relax} {
      \draw[black, line width=0.7pt] (\i+0.05,-2.1) rectangle ++(0.9,1.55);
      \foreach \d in {0,...,9}
        \draw[black, line width=0.4pt] (\i+0.5,\d) circle (1.7mm) node[font=\tiny] {\d};
    }
  \end{tikzpicture}\\[6pt]%
}

% ---- points table, built from the previous run's .aux data -----------------
% Shows "(compile again)" on the first pass, before question data exists.
\newcounter{CT@i}

\newcommand{\CT@BuildRows}{%
  \def\CT@RowQ{}%
  \def\CT@RowP{}%
  \def\CT@RowS{}%
  \setcounter{CT@i}{1}%
  \whiledo{\value{CT@i}<\numexpr\CT@numquestions+1\relax}{%
    \ifnum\value{CT@i}=1
      \edef\CT@RowQ{\arabic{CT@i}}%
      \edef\CT@RowP{\csname CT@qpts@\arabic{CT@i}\endcsname}%
      \g@addto@macro{\CT@RowS}{\rule{0pt}{0.6cm}}%
    \else
      \edef\CT@RowQ{\CT@RowQ &\arabic{CT@i}}%
      \edef\CT@RowP{\CT@RowP &\csname CT@qpts@\arabic{CT@i}\endcsname}%
      \g@addto@macro{\CT@RowS}{&\rule{0pt}{0.6cm}}%
    \fi
    \stepcounter{CT@i}%
  }%
}

% The blank row for writing marks (left out with \showscorerowfalse).
\newcommand{\CT@ScoreRow}{Score: & \CT@RowS & \\ \hline}
\newcommand{\CT@PointsTable}{%
  \@ifundefined{CT@numquestions}{%
    \begingroup   % as tall as the table will be, so the cover doesn't grow on the next run
    \setlength{\tabcolsep}{5pt}%
    \setlength{\arrayrulewidth}{0.7pt}%
    \small
    \begin{tabular}{|l|c|}
      \hline
      Question: & \textit{(compile again)} \\
      \hline
      Points: & \\
      \hline
      \ifshowscorerow Score: & \rule{0pt}{0.6cm}\\ \hline\fi
    \end{tabular}%
    \endgroup
  }{%
    \CT@BuildRows
    \begingroup
    \setlength{\tabcolsep}{5pt}%
    \setlength{\arrayrulewidth}{0.7pt}%
    \small
    \begin{tabular}{|l|*{\CT@numquestions}{c|}c|}
      \hline
      Question: & \CT@RowQ & \textbf{Total} \\
      \hline
      Points: & \CT@RowP & \textbf{\total{gtpoints}} \\
      \hline
      \ifshowscorerow\CT@ScoreRow\fi
    \end{tabular}%
    \endgroup
  }%
}

\newcommand{\CT@MetaRow}[2]{%
  \ifdefempty{#2}{}{\noindent #1\cdotfill #2\par}%
}

% One-page cover: title block, metadata, student info, points table,
% instructions, "Good luck!". Optional pieces follow the \ifshow... switches
% (or \Duration etc. being non-empty). If several long blocks overflow onto a
% second page, shorten \CoverInstructionsList.
\newcommand{\MakeCoverPage}{%
  \thispagestyle{empty}
  \newgeometry{left=\CT@ml, right=\CT@mr, bottom=\CT@mb, top=\dimexpr\CT@mt-0.5in+\CT@scan\relax, footskip=0.5in}%
  \begin{center}

  \vspace*{0pt}
  {\large\scshape \University\par}
  {\Large \Department \par}

  \vspace{9pt}
  {\Large \CourseCode\par}
  \vspace{1pt}
  {\large \CourseName\par}
  \vspace{4pt}
  {\LARGE\bfseries \DocTitle\par}
  \vspace{2pt}
  {\large \Term\par}

  \vspace{7pt}
  \rule{0.75\textwidth}{0.5pt}\par
  \vspace{3pt}

  \begingroup
  \begin{minipage}{0.75\textwidth}
    \setlength{\parskip}{3pt}\setlength{\parindent}{0pt}
    \CT@MetaRow{Instructor(s)}{\Instructors}
    \CT@MetaRow{Date}{\ExamDate}
    \CT@MetaRow{Duration}{\Duration}
    \CT@MetaRow{Due}{\Due}
    \CT@MetaRow{Weight}{\Weight}
    \CT@MetaRow{Version}{\Version}
    \ifshowaidsallowed
      \noindent Aids Allowed\cdotfill
      \begin{varwidth}[t]{0.5\linewidth}\raggedright
        \begin{itemize}[leftmargin=0pt, itemsep=1pt, topsep=0pt, parsep=0pt, label={}]
          \AidsAllowedList
        \end{itemize}
      \end{varwidth}\par
    \fi
  \end{minipage}
  \endgroup

  \vspace{3pt}
  \rule{0.75\textwidth}{0.5pt}\par

  \end{center}

  \ifshowstudentinfo
    \vspace{7pt}
    \StudentInfo
  \fi

  \ifshowpointstable
    \vspace{7pt}
    \begin{center}
    \CT@PointsTable
    \end{center}
  \fi

  \ifshowcoverinstructions
    \vspace{7pt}
    \noindent\large \textbf{Instructions}
    \normalsize
    \begin{itemize}[leftmargin=2em, itemsep=0.5pt, topsep=1pt]
      \CoverInstructionsList
    \end{itemize}
  \fi

  \ifshowgoodluck
    \vspace{7pt}
    \begin{center}
    \textit{Good luck!}
    \end{center}
  \fi

  \newpage
  \restoregeometry
}

% A labelled rough-work page (left out of the answer key and marking guide).
\newcommand{\RoughWorkPage}{%
  \ifshowsolutions\else
    \clearpage
    \begin{center}
      {\large\bfseries This page is for rough work.}\\[3pt]
      \textit{Nothing on this page will be marked unless you clearly indicate,\\
      in the space provided for that question, that your answer continues here.}
    \end{center}
    \vfill\null
  \fi
}

% Closing line with the exam's total.
\newcommand{\EndOfExam}{%
  \par\bigskip
  \begin{center}
  \rule{0.5\textwidth}{0.4pt}\\[6pt]
  \textbf{End of Examination.} This examination is out of a total of \textbf{\total{gtpoints} marks}.
  \end{center}
}

% ============================================================================
%  POINTS ENGINE
%  \begin{questions} ... \end{questions}, \question[n], \begin{parts} ...
%  \end{parts}, \qpart[n]. Points are whole numbers (LaTeX counters).
%  Give points to \question[n] only if it has no parts; otherwise leave it
%  empty and give points to each \qpart[n].
% ============================================================================
\newcounter{question}
\newcounter{ctpart}
\newcounter{qpoints}
\newcounter{gtpoints}
\regtotcounter{gtpoints}

% Fillable box ("___ / 10") by default; the starred forms of \question and
% \qpart give a plain box ("10 points") for ungraded handouts.
\newcommand{\CT@PointsBoxFillable}[1]{%
  \fbox{\rule[-0.2\baselineskip]{0pt}{0.75\baselineskip}\hspace{0.3in} / #1}%
}
\newcommand{\CT@PointsBoxPlain}[1]{%
  \fbox{\small #1~point\ifnum#1=1\else s\fi}%
}
\newcommand{\FillPointsBox}[1]{\CT@PointsBoxFillable{#1}}
\newcommand{\PlainPointsBox}[1]{\CT@PointsBoxPlain{#1}}

\newcommand{\CT@FinalizeQuestion}{%
  \ifnum\value{question}>0
    \immediate\write\@auxout{%
      \string\expandafter\string\gdef\string\csname\space
      CT@qpts@\arabic{question}\string\endcsname\string{\arabic{qpoints}\string}%
    }%
  \fi
}

\newenvironment{questions}{%
  \setcounter{question}{0}%
  \setcounter{gtpoints}{0}%
  \begin{list}{}{\labelwidth=0pt\leftmargin=0pt\itemsep=12pt\topsep=6pt}
}{%
  \end{list}
  \CT@FinalizeQuestion
  \immediate\write\@auxout{\string\gdef\string\CT@numquestions{\arabic{question}}}%
}

\newcommand{\CT@question}[2]{%
  % #1 = points (possibly empty), #2 = fillable or plain
  \CT@FinalizeQuestion
  \stepcounter{question}%
  \setcounter{qpoints}{0}%
  \setcounter{ctpart}{0}%
  \item[]\textbf{Question \arabic{question}}%
  \def\CT@qarg{#1}%
  \ifx\CT@qarg\@empty
    % Points come from the parts: show last run's total, without adding it.
    \@ifundefined{CT@qpts@\arabic{question}}{}{%
      \ \ifthenelse{\equal{#2}{plain}}{\CT@PointsBoxPlain{\csname CT@qpts@\arabic{question}\endcsname}}{\CT@PointsBoxFillable{\csname CT@qpts@\arabic{question}\endcsname}}%
    }%
  \else
    \ \ifthenelse{\equal{#2}{plain}}{\CT@PointsBoxPlain{#1}}{\CT@PointsBoxFillable{#1}}%
    \addtocounter{qpoints}{#1}%
    \addtocounter{gtpoints}{#1}%
  \fi
  \hspace{0.4em}\ignorespaces
}
\newcommand{\CT@questionfillable}[1][]{\CT@question{#1}{fillable}}
\newcommand{\CT@questionplain}[1][]{\CT@question{#1}{plain}}
\newcommand{\question}{\@ifstar{\CT@questionplain}{\CT@questionfillable}}

\newenvironment{parts}{%
  \begin{list}{(\alph{ctpart})}{\usecounter{ctpart}\leftmargin=2.2em\itemsep=6pt\topsep=4pt}
}{%
  \end{list}
}

\newcommand{\CT@qpart}[2]{%
  \item%
  \def\CT@partarg{#1}%
  \ifx\CT@partarg\@empty
  \else
    \ifthenelse{\equal{#2}{plain}}{\CT@PointsBoxPlain{#1}}{\CT@PointsBoxFillable{#1}}%
    \addtocounter{qpoints}{#1}%
    \addtocounter{gtpoints}{#1}%
  \fi
  \ \ignorespaces
}
\newcommand{\CT@qpartfillable}[1][]{\CT@qpart{#1}{fillable}}
\newcommand{\CT@qpartplain}[1][]{\CT@qpart{#1}{plain}}
\newcommand{\qpart}{\@ifstar{\CT@qpartplain}{\CT@qpartfillable}}

% Sub-parts (i), (ii) inside a part. A part that has sub-parts takes no
% points itself; \partpoints{n} shows its total in a box without counting it.
\newcounter{ctsubpart}
\newenvironment{subparts}{%
  \begin{list}{(\roman{ctsubpart})}{\usecounter{ctsubpart}\leftmargin=2.2em\itemsep=6pt\topsep=4pt}
}{%
  \end{list}
}
\newcommand{\subpart}[1][]{%
  \item%
  \def\CT@subarg{#1}%
  \ifx\CT@subarg\@empty\else
    \CT@PointsBoxFillable{#1}%
    \addtocounter{qpoints}{#1}%
    \addtocounter{gtpoints}{#1}%
  \fi
  \ \ignorespaces
}
\newcommand{\partpoints}[1]{\CT@PointsBoxFillable{#1}\ \ignorespaces}

% ============================================================================
%  TABLES -- booktabs rules, captioned and centred.
%    \begin{cleantable}{Caption} \begin{tabular}{ll} ... \end{tabular} \end{cleantable}
% ============================================================================
\newenvironment{cleantable}[2][htbp]{%
  \begin{table}[#1]
  \centering
  \caption{#2}
  \vspace{4pt}
}{%
  \end{table}
}

% ============================================================================
%  FIGURES -- an image where it is in the text (not floated), its caption
%  under it and kept with it on the page. The Exam Builder writes:
%    \begin{center}\begin{minipage}{\linewidth}\centering
%    \includegraphics[width=0.8\linewidth]{figures/a.png}
%    \captionof{figure}{The caption}
%    \end{minipage}\end{center}
%  \captionof is the caption package's (or capt-of's); if neither is loaded
%  by the start of the document, it's defined here.
% ============================================================================
\AtBeginDocument{\providecommand{\captionof}[1]{\def\@captype{#1}\caption}}
%  Several images in one figure, each with its caption "(a) ...":
%    \begin{subfigure}[t]{0.48\linewidth}\centering
%    \includegraphics[width=\linewidth]{figures/a.png}
%    \caption{Before}
%    \end{subfigure}\hfill
%    \begin{subfigure}[t]{0.48\linewidth} ... \end{subfigure}
%  inside \begin{minipage}{\linewidth}\centering\captionsetup{type=figure}
%  (outside a float), then the figure's own \caption{...}. This is the
%  subcaption package's environment; if that's loaded, its own is used.
\newcommand{\CT@subcaption}[2]{\par\vskip 3pt{\centering\small #1\ #2\par}}
\newcommand{\CT@defsubfigure}{%
  \newcounter{subfigure}[figure]%
  \renewcommand{\thesubfigure}{\alph{subfigure}}%
  \def\fnum@subfigure{(\thesubfigure)}%
  \def\ext@subfigure{lof}%
  \newenvironment{subfigure}[2][t]{\begin{minipage}[##1]{##2}\def\@captype{subfigure}\let\@makecaption\CT@subcaption}{\end{minipage}}%
}
% (With the caption package but not subcaption, subcaption is loaded too, so the
% letters follow caption's \captionsetup{type=figure}.)
\AtEndPreamble{\@ifpackageloaded{caption}{\@ifpackageloaded{subcaption}{}{\RequirePackage{subcaption}}}{}}
\AtBeginDocument{\@ifundefined{c@subfigure}{\CT@defsubfigure}{}}
% \captionsetup{type=figure} without the caption package: what follows is a
% figure's (its \caption, its subfigures lettered from (a)); other keys ignored.
\def\CT@typekey{type}
\def\CT@capseti#1=#2,#3\@nil{\def\CT@k{#1}\ifx\CT@k\CT@typekey
  \def\@captype{#2}\@ifundefined{c@sub#2}{}{\setcounter{sub#2}{0}}\fi}
\AtBeginDocument{\providecommand{\captionsetup}[2][]{\CT@capseti#2,=,\@nil}}

% ============================================================================
%  MARKING SCHEME (for assignments)
%  \begin{markscheme} \criterion{Name}{Points}{Description} ...
%  \schemetotal{N} \end{markscheme}
% ============================================================================
\newenvironment{markscheme}{%
  \small
  \begin{longtable}{@{}p{0.24\linewidth}c p{0.60\linewidth}@{}}
    \toprule
    \textbf{Criterion} & \textbf{Points} & \textbf{Description} \\
    \midrule
    \endfirsthead
    \toprule
    \textbf{Criterion} & \textbf{Points} & \textbf{Description} \\
    \midrule
    \endhead
    \bottomrule
    \endfoot
}{%
  \end{longtable}
}
\newcommand{\criterion}[3]{%
  \textbf{#1} & #2 & #3 \\
  \addlinespace
}
\newcommand{\schemetotal}[1]{%
  \midrule
  \textbf{Total} & \textbf{#1} & \\
}

% ============================================================================
%  ADMONITIONS AND CALLOUTS -- all black and white, each with a small icon.
%    \begin{warning} ... \end{warning}, \begin{note} ... \end{note}:
%      a paragraph with its icon in the margin.
%    \begin{callout}[icon]{Title} ... \end{callout}: a framed box with the
%      icon at its top left, the title in bold, then the text. It can break
%      across pages. The title can be empty: \begin{callout}[tip]{}.
%      Icons: info (the default), note, tip, warning, alert, task, question,
%      none (no icon).
% ============================================================================
\tikzset{CT@icon/.style={black, line width=0.8pt, line cap=round, line join=round}}
\newcommand{\CT@IconPic}[1]{%
  \begin{tikzpicture}[baseline={([yshift=-0.55ex]current bounding box.center)}, CT@icon]
    \useasboundingbox (0,0) rectangle (0.38,0.38);
    #1
  \end{tikzpicture}%
}
% An exclamation mark, centred on x, from y1 (top) down to y2, with its dot at y3.
\newcommand{\CT@Bang}[4]{\draw (#1,#2) -- (#1,#3); \fill (#1,#4) circle (0.032);}
\newcommand{\CT@Icon@info}{\CT@IconPic{%
  \draw (0.19,0.19) circle (0.18);
  \fill (0.19,0.285) circle (0.032);
  \draw (0.19,0.215) -- (0.19,0.09);}}
\newcommand{\CT@Icon@note}{\CT@IconPic{%
  \draw (0.05,0.01) -- (0.05,0.37) -- (0.23,0.37) -- (0.33,0.27) -- (0.33,0.01) -- cycle;
  \draw (0.23,0.37) -- (0.23,0.27) -- (0.33,0.27);
  \draw (0.11,0.19) -- (0.27,0.19) (0.11,0.11) -- (0.27,0.11);}}
\newcommand{\CT@Icon@tip}{\CT@IconPic{%
  \draw (0.25,0.09) -- (0.259,0.14) arc[start angle=-58, end angle=238, radius=0.13] -- (0.13,0.09) -- cycle;
  \draw (0.15,0.025) -- (0.23,0.025);}}
\newcommand{\CT@Icon@warning}{\CT@IconPic{%
  \draw (0.01,0.02) -- (0.19,0.36) -- (0.37,0.02) -- cycle;
  \CT@Bang{0.19}{0.235}{0.135}{0.075}}}
\newcommand{\CT@Icon@alert}{\CT@IconPic{%
  \draw (0.19,0.19) +(22.5:0.195) -- +(67.5:0.195) -- +(112.5:0.195) -- +(157.5:0.195)
    -- +(202.5:0.195) -- +(247.5:0.195) -- +(292.5:0.195) -- +(337.5:0.195) -- cycle;
  \CT@Bang{0.19}{0.29}{0.155}{0.09}}}
\newcommand{\CT@Icon@task}{\CT@IconPic{%
  \draw[rounded corners=0.6pt] (0.02,0.02) rectangle (0.36,0.36);
  \draw (0.09,0.195) -- (0.165,0.115) -- (0.295,0.275);}}
\newcommand{\CT@Icon@question}{\CT@IconPic{%
  \draw (0.19,0.19) circle (0.18);
  \draw (0.13,0.255) arc[start angle=180, end angle=-50, radius=0.06] -- (0.19,0.175) -- (0.19,0.145);
  \fill (0.19,0.085) circle (0.032);}}
\newcommand{\CT@Icon@none}{}
\newcommand{\CT@WarningIcon}{\CT@Icon@warning}
\newcommand{\CT@NoteIcon}{\CT@Icon@info}
\newlength{\CT@IconSep}
\setlength{\CT@IconSep}{1.2em}
\newcommand{\CT@StartAdmonition}[1]{%
  \par\medskip
  \noindent
  \parshape=2
    \CT@IconSep \dimexpr\linewidth-\CT@IconSep\relax
    0pt         \linewidth
  \llap{\makebox[\CT@IconSep][c]{#1}}%
  \ignorespaces
}
\newenvironment{warning}
  {\CT@StartAdmonition{\CT@WarningIcon}}
  {\par\medskip}
\newenvironment{note}
  {\CT@StartAdmonition{\CT@NoteIcon}}
  {\par\medskip}

\RequirePackage{tcolorbox}
\tcbuselibrary{breakable, skins}
\newcommand{\CT@co@icon}{info}
\newcommand{\CT@co@title}{}
\newlength{\CT@co@left}
\newcommand{\CT@CalloutIcon}{%
  \ifx\CT@co@icon\CT@co@none\else
    \node[anchor=north west, inner sep=0pt] at ([xshift=8pt, yshift=-6.2pt]frame.north west)
      {\csname CT@Icon@\CT@co@icon\endcsname};%
  \fi
}
\def\CT@co@none{none}
\newtcolorbox{CT@calloutbox}{%
  enhanced, breakable,
  colback=white, colframe=black, boxrule=0.6pt, arc=1.5pt,
  left=\CT@co@left, right=8pt, top=5pt, bottom=5pt,
  before skip=8pt, after skip=8pt,
  parbox=false,
  before upper={\setlength{\parindent}{0pt}\setlength{\parskip}{0pt}\ifx\CT@co@title\@empty\else{\bfseries\CT@co@title\par}\nobreak\vspace{3pt}\fi},
  overlay unbroken and first={\CT@CalloutIcon},
}
\newenvironment{callout}[2][info]{%
  \def\CT@co@icon{#1}%
  \@ifundefined{CT@Icon@\CT@co@icon}{\def\CT@co@icon{info}}{}%
  \def\CT@co@title{#2}%
  \ifx\CT@co@icon\CT@co@none\setlength{\CT@co@left}{8pt}\else\setlength{\CT@co@left}{26pt}\fi
  \begin{CT@calloutbox}%
}{%
  \end{CT@calloutbox}%
}

% ============================================================================
%  QUIZ WIDGETS
% ============================================================================
% Checkbox (square) with label
\newcommand{\checkbox}[1][Option]{%
  \begin{tikzpicture}[baseline=0]
    \node[draw=black, minimum size=0.5cm] (s) {};
    \CT@ptag{}{-0.25cm}{-0.25cm}{0.5cm}{0.5cm}\CT@doneid
    \node[right=0cm of s, align=left]{#1};
  \end{tikzpicture}%
}

% Multiple-choice bubble; \correctchoice fills it in the answer key.
\newcommand{\CT@choice}[2]{%
  \begin{tikzpicture}[baseline=0]
    \node[circle, draw=black, fill=#1, minimum size=0.5cm] (s) {};
    \CT@ptag{}{-0.25cm}{-0.25cm}{0.5cm}{0.5cm}\CT@doneid
    \node[right=0cm of s, yshift=-0.3mm, align=left]{#2};
  \end{tikzpicture}%
}
\newcommand{\choice}[1][Option]{\CT@choice{white}{#1}}
\newcommand{\correctchoice}[1][Option]{\ifshowsolutions\CT@choice{black}{#1}\else\CT@choice{white}{#1}\fi}

% True / False bubbles: \tf (blank), or \TrueFalse{true} / \TrueFalse{false},
% which fills the answer in the key.
\newcommand{\CT@tf}[2]{%
  \\~\\
  \begin{tikzpicture}
    \node[circle, draw=black, fill=#1, minimum size=0.5cm] at (0,0) (t) {};
    \CT@ptag{:T}{-0.25cm}{-0.25cm}{0.5cm}{0.5cm}%
    \CT@ptag{:F}{3.75cm}{-0.25cm}{0.5cm}{0.5cm}\CT@doneid
    \node[right=0cm of t, yshift=-1mm, align=left]{True};
    \node[circle, draw=black, fill=#2, minimum size=0.5cm] at (4,0) (f) {};
    \node[right=0cm of f, yshift=-1mm, align=left]{False};
  \end{tikzpicture}%
}
\newcommand{\tf}{\CT@tf{white}{white}}
\newcommand{\TrueFalse}[1]{%
  \ifshowsolutions
    \ifthenelse{\equal{#1}{true}}{\CT@tf{black}{white}}{\CT@tf{white}{black}}%
  \else\tf\fi
}

% Multiple select: \checkbox for each option, \correctcheckbox for the right
% ones (ticked in the answer key).
\newcommand{\correctcheckbox}[1][Option]{%
  \begin{tikzpicture}[baseline=0]
    \node[draw=black, minimum size=0.5cm] (s) {\ifshowsolutions$\checkmark$\fi};
    \CT@ptag{}{-0.25cm}{-0.25cm}{0.5cm}{0.5cm}\CT@doneid
    \node[right=0cm of s, align=left]{#1};
  \end{tikzpicture}%
}

% Choices laid out in n columns: \begin{choicecols}{3} \choice[..] & ... \end{choicecols}
\newenvironment{choicecols}[1]{%
  \par\smallskip\noindent
  \begin{tabular}{@{}*{#1}{p{\dimexpr\linewidth/#1-2\tabcolsep\relax}}@{}}%
}{%
  \end{tabular}\par
}

% ---- Answer components: blanks and boxes inside a question's text --------
% Each shows its answer only in the answer key.
%   \ansblank[3cm]{answer}       a line to write on
%   \ansbox{4cm}{1.2cm}{answer}  a box of a given size
%   \ansnum[2.5cm]{answer}       a one-line box for a number
%   \ansfrac[1.5cm]{num}{den}    a fraction: two boxes over each other
%   \anscells[7mm]{a,b,c,d}      a row of cells (one per list item; leave items empty for blank cells;
%                                \given{x} for a cell printed in every copy)
%   \anscell{w}{h}{answer}       a table cell to fill in, w wide and h high (see Tables below)
\newcommand{\CT@ans}[1]{\ifshowsolutions #1\fi}
% With \ScanID before them, each is tagged for the grader (see SCANNING).
\newcommand{\ansblank}[2][3cm]{\CT@htag{}{#1}{1.6em}{-0.4em}\CT@doneid\underline{\makebox[#1]{\CT@ans{#2}}}}
\newcommand{\ansbox}[3]{\CT@boxed{}{\fbox{\parbox[c][#2][c]{#1}{\centering\strut\CT@ans{#3}}}}\CT@doneid}
\newcommand{\ansnum}[2][2.5cm]{\CT@boxed{}{\fbox{\makebox[#1][c]{\rule[-0.35em]{0pt}{1.35em}\CT@ans{#2}}}}\CT@doneid}
\newcommand{\ansfrac}[3][1.5cm]{%
  \ensuremath{\vcenter{\hbox{\CT@boxed{:n}{\fbox{\makebox[#1][c]{\rule[-0.3em]{0pt}{1.2em}\CT@ans{#2}}}}}\vspace{2pt}\hrule height 0.6pt\vspace{2pt}\hbox{\CT@boxed{:d}{\fbox{\makebox[#1][c]{\rule[-0.3em]{0pt}{1.2em}\CT@ans{#3}}}}}}}%
  \CT@doneid
}
\newcommand{\anscells}[2][7mm]{%
  \tikz[baseline=0.25*#1]{\foreach \x [count=\i from 0] in {#2} {\draw[line width=0.4pt] (\i*#1,0) rectangle ++(#1,#1); \CT@ptag{:c\i}{\i*#1}{0pt}{#1}{#1}\node at (\i*#1+0.5*#1,0.5*#1) {\CT@cellshow{\x}};}}%
  \CT@doneid
}
% A cell's text: all of it in the key; in the student copy only what's \given.
% (There the text is set in a box that's thrown away, with \given keeping what it holds.)
\newcommand{\given}[1]{#1}
\newcommand{\CT@cellshow}[1]{%
  \ifshowsolutions #1\else
    \begingroup\gdef\CT@got{}\setbox\z@\hbox{\def\given##1{\gdef\CT@got{##1}}#1}\CT@got\endgroup
  \fi}
% ---- Tables: sizes and cells to fill in ------------------------------------
% A column of a set width is the array package's w{c}{1.5cm} (l, c or r);
% \rowheight{8mm} at the start of a row makes the row that tall, centred on
% its text. \anscell{w}{h}{answer}: a cell to fill in, w by h (its column's
% width and its row's height), with the answer only in the key; after
% \ScanID it's tagged for the grader.
\newcommand{\rowheight}[1]{\rule[\dimexpr.32em-#1/2\relax]{0pt}{#1}}
\newcommand{\anscell}[3]{%
  \CT@htag{}{#1}{#2}{\dimexpr.32em-#2/2\relax}\CT@doneid
  \makebox[#1][c]{\rule[\dimexpr.32em-#2/2\relax]{0pt}{#2}\CT@ans{#3}}}

% Blank underline (for fill-in-the-blank prose)
\newcommand{\blank}[1][2cm]{\underline{\hspace{#1}}}

% Numeric answer box
\newcommand{\numbox}[1][5em]{%
  \begin{tabular}{|c|}\hline \hspace{#1} \\ \\ \\ \hline\end{tabular}%
}

% Answer box of a given size; the answer shows in it only in the key.
%   \answerbox{6cm}{1.5cm}{42}
\newcommand{\answerbox}[3]{%
  \par\smallskip\noindent
  \fbox{\parbox[c][#2][c]{#1}{\centering\strut\ifshowsolutions #3\fi}}\par
}

% A row of n adjacent equal-size boxes: \BoxArray[cellwidth]{n}
\newcommand{\BoxArray}[2][7mm]{%
  \noindent\begin{tabular}{|*{#2}{>{\rule{0pt}{#1}\centering\arraybackslash}p{#1}|}}
    \hline
     \\
    \hline
  \end{tabular}%
}

% Fractional answer boxes (numerator / denominator)
\newcommand{\fractional}[1][]{%
  #1%
  \begin{tabular}{|c|}\hline \hspace{5em} \\ \\ \\ \hline\end{tabular}%
  $\Bigg/$%
  \begin{tabular}{|c|}\hline \hspace{5em} \\ \\ \\ \hline\end{tabular}%
}

% ============================================================================
%  LISTINGS
%  \begin{lstlisting}[style=python] ... \end{lstlisting}
%  style=struct: the same code box for data-structure skeletons, without
%  keyword highlighting or line numbers.
% ============================================================================
\RequirePackage{listings}

\definecolor{python@bg}      {RGB}{252, 252, 252}
\definecolor{python@rule}    {RGB}{200, 200, 200}
\definecolor{python@lineno}  {RGB}{160, 160, 160}
\definecolor{python@keyword} {RGB}{ 12,  94, 173}
\definecolor{python@builtin} {RGB}{143,  47, 158}
\definecolor{python@string}  {RGB}{163,  21,  21}
\definecolor{python@comment} {RGB}{ 96, 139,  78}
\definecolor{python@decorator}{RGB}{143,  47, 158}

\lstdefinestyle{python}{
  language=Python,
  basicstyle=\ttfamily\small,
  commentstyle=\color{python@comment}\itshape,
  keywordstyle=\color{python@keyword}\bfseries,
  keywordstyle={[2]\color{python@builtin}},
  keywordstyle={[3]\color{python@decorator}},
  stringstyle=\color{python@string},
  numberstyle=\tiny\color{python@lineno},
  numbers=left,
  numbersep=10pt,
  tabsize=4,
  showstringspaces=false,
  breaklines=true,
  breakatwhitespace=true,
  frame=single,
  framesep=4pt,
  rulecolor=\color{python@rule},
  backgroundcolor=\color{python@bg},
  xleftmargin=2.3em,
  framexleftmargin=2.3em,
  morekeywords={[2]
    abs, all, any, ascii, bin, bool, breakpoint, bytearray, bytes,
    callable, chr, classmethod, compile, complex, delattr, dict, dir,
    divmod, enumerate, eval, exec, filter, float, format, frozenset,
    getattr, globals, hasattr, hash, help, hex, id, input, int,
    isinstance, issubclass, iter, len, list, locals, map, max,
    memoryview, min, next, object, oct, open, ord, pow, print,
    property, range, repr, reversed, round, set, setattr, slice,
    sorted, staticmethod, str, sum, super, tuple, type, vars, zip,
    None, True, False,
    Optional, Union, List, Dict, Tuple, Set, Any, Callable
  },
  morekeywords={[3]
    @property, @staticmethod, @classmethod, @abstractmethod,
    @dataclass, @overload
  },
}

\lstdefinestyle{struct}{
  language=,
  comment=[l]{\#},
  basicstyle=\ttfamily\small,
  commentstyle=\color{python@comment}\itshape,
  numbers=none,
  tabsize=4,
  showstringspaces=false,
  breaklines=true,
  breakatwhitespace=true,
  frame=single,
  framesep=4pt,
  rulecolor=\color{python@rule},
  backgroundcolor=\color{python@bg},
  xleftmargin=1.5em,
  framexleftmargin=1.5em,
}

\endinput
