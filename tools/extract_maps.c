/* Read-only, fail-closed exporter for this database's single-page Memo rows.
 * Bind Number BEFORE fetching. Use mdb_find_pg_row, not mdb_ole_read:
 * the latter strips four bytes from these single-page objects.
 * Usage: extract_maps server.dat existing-output-directory
 */
#include <mdbtools.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>

static uint32_t le32(const unsigned char *p) {
    return (uint32_t)p[0] | (uint32_t)p[1]<<8 | (uint32_t)p[2]<<16 | (uint32_t)p[3]<<24;
}
int main(int argc, char **argv) {
    if (argc != 3) { fprintf(stderr,"usage: extract_maps database output-dir\n"); return 1; }
    MdbHandle *db=mdb_open(argv[1], MDB_NOFLAGS);
    if (!db) return 1;
    MdbTableDef *table=mdb_read_table_by_name(db,"Maps",MDB_TABLE);
    if (!table) return 1;
    mdb_read_columns(table);
    int number=-1, data=-1;
    for (unsigned i=0;i<table->num_cols;i++) {
        MdbColumn *col=g_ptr_array_index(table->columns,i);
        if (!strcmp(col->name,"Number")) number=i;
        if (!strcmp(col->name,"Data")) data=i;
    }
    if (number<0 || data<0) return 1;
    char idbuf[64], path[4096]; int idlen=0;
    mdb_bind_column(table,number+1,idbuf,&idlen);
    mdb_rewind_table(table);
    snprintf(path,sizeof(path),"%s/manifest.json",argv[2]);
    FILE *manifest=fopen(path,"w"); if (!manifest) return 1;
    fprintf(manifest,"{\"table_rows\":%u,\"maps\":[", table->num_rows);
    unsigned count=0; unsigned char seen[65536]={0};
    while (mdb_fetch_row(table)) {
        char *end=NULL; long id=strtol(idbuf,&end,10);
        if (!end || *end || id<0 || id>=65536 || seen[id]) { fprintf(stderr,"invalid/duplicate ID\n"); return 1; }
        seen[id]=1;
        MdbColumn *col=g_ptr_array_index(table->columns,data);
        if (col->cur_value_len != 12) { fprintf(stderr,"unexpected memo header map %ld\n",id); return 1; }
        unsigned char header[12]; memcpy(header,db->pg_buf+col->cur_value_start,12);
        uint32_t flagsize=le32(header), ref=le32(header+4);
        if ((flagsize & 0xff000000u) != 0x40000000u) { fprintf(stderr,"unsupported memo mode\n"); return 1; }
        size_t expected=flagsize & 0x00ffffffu, len=0; void *buf=NULL; int off=0;
        if (mdb_find_pg_row(db,ref,&buf,&off,&len)<0 || len != expected || !buf) {
            fprintf(stderr,"memo extent mismatch map %ld: %zu vs %zu\n",id,len,expected); return 1;
        }
        snprintf(path,sizeof(path),"%s/map_%04ld.memo",argv[2],id);
        FILE *out=fopen(path,"wb"); if (!out) return 1;
        if (fwrite((unsigned char*)buf+off,1,len,out)!=len) return 1;
        if (fclose(out)) return 1;
        fprintf(manifest,"%s{\"id\":%ld,\"file\":\"map_%04ld.memo\",\"bytes\":%zu,\"page\":%u,\"row\":%u}",
            count?",":"",id,id,len,ref>>8,ref&255);
        count++;
    }
    fprintf(manifest,"],\"count\":%u}\n",count);
    if (fclose(manifest)) return 1;
    if (count != table->num_rows) { fprintf(stderr,"table count mismatch\n"); return 1; }
    printf("Extracted %u / %u Maps rows, all memo extents verified.\n",count,table->num_rows);
    mdb_free_tabledef(table); mdb_close(db); return 0;
}
